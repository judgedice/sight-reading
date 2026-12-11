//! A thread-driven fake output device (feature `fake`). It calls [`Engine::render`] from its own thread in real
//! time: one callback per buffer, each started by a sleep-until loop on the monotonic host clock, with the
//! callback's `host_ns` read right after the wake-up, exactly as a real driver thread would.
//!
//! Two modes, chosen by `OpenConfig::input`:
//!
//! * Output only: a plain render loop. Any rate and buffer size, a clock that runs fast or slow by some ppm,
//!   per-callback wake-up jitter, a [`Recorder`] of what was rendered, interruptions on demand.
//! * Duplex (`input: true`): `sr_audio_core::sim::SimDuplex` driven in real time. One thread sleeps until
//!   `next_time_sec()` of the simulation (on the monotonic clock, `host0 = host_clock::now_ns()` at start) and
//!   runs the next callback. What the engine renders returns to the input after `loop_delay_ms` at `loop_gain`,
//!   plus an optional input signal. The recorder is not filled in this mode (the simulation does not expose
//!   its output buffer).
//!
//! The input signal (`FakeConfig::input_signal`, or `SR_FAKE_INPUT_F32` through [`FakeConfig::from_env`]) is raw
//! mono `f32` at the input rate. **Sample 0 is input frame `m0`, the first input frame whose value the
//! simulation asks for after [`DeviceIo::capture_requested`] returned**: that is the first frame of the next
//! input callback, so its engine position is the render head at that moment plus up to one buffer. The app calls
//! `capture_requested` from `audio_capture_start` (and from `audio_measure_loopback`) before it asks the engine
//! for the capture, so with settled clocks the capture's first sample is the same frame or one callback later:
//! signal sample 0 lands at packet 0 sample 0, or up to one buffer (`buffer_frames`) before it (then the first
//! samples of the file are not in the capture). It plays once and is followed by silence; it is added to the
//! looped-back output. An exact end-to-end test should therefore find a marker in the packets rather than assume
//! an offset, or start the file with that much silence.
//!
//! For an end-to-end test that must place a signal on a take's timeline, [`SignalControl`] (the
//! `signal_control` field of the configuration) replaces the signal while the device runs and says at which
//! **engine second** sample 0 lands: input frame `m`, sampled at true time `t` seconds (which is engine time, the
//! simulated output clock having no error), carries `data[round((t - start) * input_rate)]`. The signal is added to
//! the looped-back output like the file's.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use sr_audio_core::capture::ClockRelation;
use sr_audio_core::latency::{LatencyParts, LatencyReport, Transport};
use sr_audio_core::sim::{SimConfig, SimDuplex};
use sr_audio_core::Engine;

use crate::{
    current_platform, host_clock, DeviceError, DeviceEvent, DeviceIo, EngineFactory, InputDeviceInfo, OutputDeviceInfo, InterruptionReason, OpenConfig, OpenInfo, RouteFacts,
    StreamKind,
};

/// The fake device's inputs. One microphone normally; with the end-to-end hooks on (`SR_E2E_HOOKS=1`) two, so a test
/// can switch between them. Both hear the same simulated loop: only their ids (and so the route key) differ. The id
/// is what the route facts carry as `input_uid`, as on a real device. The first one is the default.
pub fn input_devices(hooks: bool) -> Vec<InputDeviceInfo> {
    let mic = |id: &str, name: &str, is_default: bool| InputDeviceInfo { id: id.to_string(), name: name.to_string(), is_default };
    if hooks {
        vec![mic("fake:input:a", "Fake microphone A", true), mic("fake:input:b", "Fake microphone B", false)]
    } else {
        vec![mic("fake:input", "Fake microphone", true)]
    }
}

/// The fake device's outputs. One normally; with the end-to-end hooks on two, the second a Bluetooth one, so a test can
/// choose between them. The first one is the default. The id is what the route facts carry as `output_uid`.
pub fn output_devices(hooks: bool) -> Vec<OutputDeviceInfo> {
    let out = |id: &str, name: &str, is_default: bool, transport: Transport| OutputDeviceInfo { id: id.to_string(), name: name.to_string(), is_default, transport };
    let mut list = vec![out("fake:output", "Fake speakers", true, Transport::BuiltIn)];
    if hooks {
        list.push(out("fake:output:bt", "Fake earbuds", false, Transport::Bluetooth));
    }
    list
}

/// The output to open for a choice: `None` is the default; an id, then a name, otherwise not found.
fn resolve_output(wanted: Option<&str>) -> Result<OutputDeviceInfo, DeviceError> {
    let devices = output_devices(true);
    match wanted {
        None => Ok(devices[0].clone()),
        Some(w) => devices.iter().find(|d| d.id == w || d.name == w).cloned().ok_or_else(|| DeviceError::DeviceNotFound(w.to_string())),
    }
}

/// The input to open for a choice: `None` is the default (the first listed); an id, then a name, otherwise not found.
fn resolve_input(devices: &[InputDeviceInfo], wanted: Option<&str>) -> Result<InputDeviceInfo, DeviceError> {
    match wanted {
        None => devices.iter().find(|d| d.is_default).or_else(|| devices.first()).cloned().ok_or(DeviceError::NoInputDevice),
        Some(w) => devices
            .iter()
            .find(|d| d.id == w)
            .or_else(|| devices.iter().find(|d| d.name == w))
            .cloned()
            .ok_or_else(|| DeviceError::InputNotFound(w.to_string())),
    }
}

/// How the fake device behaves.
#[derive(Debug, Clone, PartialEq)]
pub struct FakeConfig {
    /// Stream rate, Hz (the engine rate).
    pub rate: u32,
    /// Frames per callback.
    pub buffer_frames: u32,
    /// Interleaved channels handed to the engine.
    pub channels: usize,
    /// The device clock runs this many parts per million fast (positive) or slow (negative) against the host.
    pub drift_ppm: f64,
    /// Each wake-up is delayed by a pseudo-random amount up to this many microseconds (never early).
    pub jitter_us: u32,
    /// Frames of channel 0 the recorder keeps (a ring: the oldest frames are overwritten); 0 = no recorder.
    pub record_frames: usize,
    /// Run the duplex simulation even when opened with `input: false`, so that `set_input(true)` works later
    /// (the app sets this through [`FakeConfig::from_env`]).
    pub duplex: bool,
    /// Duplex only: input stream rate, Hz (`SR_FAKE_IN_RATE`).
    pub input_rate: u32,
    /// Duplex only: delay from output to input, milliseconds (`SR_FAKE_LOOP_MS`).
    pub loop_delay_ms: f64,
    /// Duplex only: gain of the looped-back output (`SR_FAKE_LOOP_GAIN`).
    pub loop_gain: f32,
    /// Duplex only: the input clock runs this many ppm fast against its nominal rate (`SR_FAKE_PPM`).
    pub in_ppm: f64,
    /// Duplex only: mono samples at `input_rate`, see the module text for sample 0 (`SR_FAKE_INPUT_F32`).
    pub input_signal: Option<Arc<[f32]>>,
    /// Duplex only: replaces the signal while running and places it by engine time (test hook, see the module text).
    pub signal_control: SignalControl,
    /// The inputs the device lists (see [`input_devices`]); `SR_E2E_HOOKS=1` through [`FakeConfig::from_env`] gives two.
    pub inputs: Vec<InputDeviceInfo>,
}

impl Default for FakeConfig {
    fn default() -> Self {
        FakeConfig {
            rate: 48_000,
            buffer_frames: 256,
            channels: 2,
            drift_ppm: 0.0,
            jitter_us: 0,
            record_frames: 0,
            duplex: false,
            input_rate: 48_000,
            loop_delay_ms: 23.4,
            loop_gain: 0.5,
            in_ppm: 0.0,
            input_signal: None,
            signal_control: SignalControl::default(),
            inputs: input_devices(false),
        }
    }
}

impl FakeConfig {
    /// The default configuration with the duplex settings of the environment applied: `SR_FAKE_LOOP_MS`,
    /// `SR_FAKE_LOOP_GAIN`, `SR_FAKE_IN_RATE`, `SR_FAKE_PPM`, `SR_FAKE_INPUT_F32` (path of a raw little-endian
    /// mono `f32` file at the input rate).
    pub fn from_env() -> Result<FakeConfig, String> {
        Self::from_lookup(|k| std::env::var(k).ok())
    }

    /// As [`FakeConfig::from_env`] with the variables read through `get` (tests).
    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<FakeConfig, String> {
        fn num<T: std::str::FromStr>(get: &impl Fn(&str) -> Option<String>, key: &str, into: &mut T) -> Result<(), String> {
            if let Some(v) = get(key) {
                *into = v.trim().parse().map_err(|_| format!("{key}: cannot parse {v:?}"))?;
            }
            Ok(())
        }
        let mut c = FakeConfig { duplex: true, inputs: input_devices(get("SR_E2E_HOOKS").as_deref() == Some("1")), ..FakeConfig::default() };
        num(&get, "SR_FAKE_LOOP_MS", &mut c.loop_delay_ms)?;
        num(&get, "SR_FAKE_LOOP_GAIN", &mut c.loop_gain)?;
        num(&get, "SR_FAKE_IN_RATE", &mut c.input_rate)?;
        num(&get, "SR_FAKE_PPM", &mut c.in_ppm)?;
        if let Some(path) = get("SR_FAKE_INPUT_F32") {
            let bytes = std::fs::read(&path).map_err(|e| format!("SR_FAKE_INPUT_F32 {path}: {e}"))?;
            if bytes.len() % 4 != 0 {
                return Err(format!("SR_FAKE_INPUT_F32 {path}: length is not a multiple of 4 bytes"));
            }
            c.input_signal = Some(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect());
        }
        Ok(c)
    }
}

/// A signal that can be replaced while the device runs, and the engine second at which its sample 0 lands.
/// Clones share one slot; two controls are equal when they are the same slot.
#[derive(Debug, Clone, Default)]
pub struct SignalControl {
    inner: Arc<ControlInner>,
}

#[derive(Debug, Default)]
struct ControlInner {
    active: AtomicBool,
    slot: Mutex<Option<ControlSlot>>,
}

#[derive(Debug)]
struct ControlSlot {
    data: Arc<[f32]>,
    start_sec: f64,
}

impl PartialEq for SignalControl {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.inner, &other.inner)
    }
}

impl SignalControl {
    /// From now on the input carries `data` (mono, at the input rate) with sample 0 at `start_engine_sec`.
    pub fn set(&self, data: Arc<[f32]>, start_engine_sec: f64) {
        *self.inner.slot.lock().unwrap_or_else(|p| p.into_inner()) = Some(ControlSlot { data, start_sec: start_engine_sec });
        self.inner.active.store(true, Ordering::Release);
    }

    /// Back to the signal of the file (or none).
    pub fn clear(&self) {
        self.inner.active.store(false, Ordering::Release);
        *self.inner.slot.lock().unwrap_or_else(|p| p.into_inner()) = None;
    }

    /// The value at input time `t` seconds: `None` while no signal is set (or the setter holds the slot, one sample).
    fn at(&self, t: f64, input_rate: f64) -> Option<f32> {
        if !self.inner.active.load(Ordering::Acquire) {
            return None;
        }
        let g = self.inner.slot.try_lock().ok()?;
        let slot = g.as_ref()?;
        let idx = ((t - slot.start_sec) * input_rate).round();
        Some(if idx < 0.0 { 0.0 } else { slot.data.get(idx as usize).copied().unwrap_or(0.0) })
    }
}

/// The optional input signal and the moment it starts.
#[derive(Debug)]
struct SignalState {
    data: Arc<[f32]>,
    armed: AtomicBool,
    /// Input frame of sample 0; `u64::MAX` until the simulation first asks for a frame while armed.
    from: AtomicU64,
}

#[derive(Debug, Default)]
struct RecordInner {
    /// Engine frame of `samples[0]`.
    first_frame: u64,
    samples: VecDeque<f32>,
    /// Frames ever recorded.
    total: u64,
}

/// What the fake device rendered (channel 0, which carries the mono mix), as a ring of the latest frames.
#[derive(Debug, Clone)]
pub struct Recorder {
    inner: Arc<Mutex<RecordInner>>,
    capacity: usize,
}

impl Recorder {
    fn push(&self, head_before: u64, chunk: impl Iterator<Item = f32>) {
        let mut g = self.inner.lock().unwrap();
        if g.total == 0 {
            g.first_frame = head_before;
        }
        for s in chunk {
            if g.samples.len() == self.capacity {
                g.samples.pop_front();
                g.first_frame += 1;
            }
            g.samples.push_back(s);
            g.total += 1;
        }
    }

    /// Frames recorded since the device opened (including ones the ring has since overwritten).
    pub fn total_frames(&self) -> u64 {
        self.inner.lock().unwrap().total
    }

    /// The kept frames: the engine frame of the first one, and the samples.
    pub fn snapshot(&self) -> (u64, Vec<f32>) {
        let g = self.inner.lock().unwrap();
        (g.first_frame, g.samples.iter().copied().collect())
    }

    /// Blocks until at least `frames` frames have been recorded, or `timeout` passes; true when reached.
    pub fn wait_for_frames(&self, frames: u64, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if self.total_frames() >= frames {
                return true;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        self.total_frames() >= frames
    }
}

/// The fake output device.
pub struct FakeIo {
    config: FakeConfig,
    recorder: Option<Recorder>,
    running: Option<Running>,
    events: Option<Sender<DeviceEvent>>,
    /// Duplex mode only.
    duplex: Option<DuplexState>,
    /// The chosen input (`None` = the default), kept across `close`/`open` like a real host's choice would be by the caller.
    input_choice: Option<String>,
    /// The output the last `open` chose (the default one before any).
    output: OutputDeviceInfo,
}

struct DuplexState {
    /// Whether the input counts as open (the simulation keeps feeding it either way).
    input_open: Arc<AtomicBool>,
    signal: Option<Arc<SignalState>>,
    /// Counts input stream restarts (a device change); the simulation thread restarts its capture half's input clock for each.
    restarts: Arc<AtomicU64>,
}

struct Running {
    stop: Arc<AtomicBool>,
    join: JoinHandle<()>,
}

impl FakeIo {
    /// A closed fake device.
    pub fn new(config: FakeConfig) -> Self {
        let recorder = (config.record_frames > 0)
            .then(|| Recorder { inner: Arc::new(Mutex::new(RecordInner::default())), capacity: config.record_frames });
        FakeIo { config, recorder, running: None, events: None, duplex: None, input_choice: None, output: output_devices(false).remove(0) }
    }

    /// The recorder, when `record_frames > 0`. Valid before and after `open`.
    pub fn recorder(&self) -> Option<Recorder> {
        self.recorder.clone()
    }

    /// Raises an interruption as a failing stream would (no effect while closed).
    pub fn inject_interruption(&self, reason: InterruptionReason) {
        if let Some(tx) = &self.events {
            let _ = tx.send(DeviceEvent::Interruption { stream: StreamKind::Output, reason });
        }
    }

    fn input_open(&self) -> bool {
        self.duplex.as_ref().is_some_and(|d| d.input_open.load(Ordering::Relaxed))
    }

    fn facts(&self) -> RouteFacts {
        let input = self.input_open();
        let uid = resolve_input(&self.config.inputs, self.input_choice.as_deref()).map(|d| d.id).unwrap_or_else(|_| "fake:input".to_string());
        RouteFacts {
            output_uid: self.output.id.clone(),
            input_uid: input.then_some(uid),
            output_transport: Transport::Unknown,
            input_transport: input.then_some(Transport::Unknown),
            platform: current_platform(),
            direct_hardware: false,
            low_latency_feature: false,
        }
    }

    fn parts(&self) -> LatencyParts {
        LatencyParts {
            out_buffer: Some(self.config.buffer_frames as f64 / self.config.rate as f64),
            in_buffer: self.input_open().then(|| self.config.buffer_frames as f64 / self.config.input_rate as f64),
            ..LatencyParts::default()
        }
    }

    fn info(&self) -> OpenInfo {
        let facts = self.facts();
        let latency = LatencyReport::new(self.parts(), &facts.trust_facts());
        let input = self.input_open();
        OpenInfo {
            engine_rate: self.config.rate,
            out_frames: self.config.buffer_frames,
            in_frames: input.then_some(self.config.buffer_frames),
            input_rate: input.then_some(self.config.input_rate),
            // One simulated clock when nothing drifts; otherwise left to measurement.
            clock_relation: if input && self.config.in_ppm == 0.0 { ClockRelation::Shared } else { ClockRelation::Unknown },
            route: facts,
            latency,
            session_type: None,
        }
    }
}

impl Drop for FakeIo {
    fn drop(&mut self) {
        self.close();
    }
}

/// xorshift64*, for the jitter.
fn next_rand(state: &mut u64) -> u64 {
    *state ^= *state >> 12;
    *state ^= *state << 25;
    *state ^= *state >> 27;
    state.wrapping_mul(0x2545_F491_4F6C_DD1D)
}

fn sleep_until(target: Instant) {
    // Coarse sleep, then yield-spin for the last 300 microseconds: the sleep granularity of a loaded CI machine
    // is the dominant error otherwise.
    let coarse = Duration::from_micros(300);
    loop {
        let now = Instant::now();
        if now >= target {
            return;
        }
        let left = target - now;
        if left > coarse {
            std::thread::sleep(left - coarse);
        } else {
            std::thread::yield_now();
        }
    }
}

fn run(cfg: FakeConfig, mut engine: Engine, recorder: Option<Recorder>, stop: Arc<AtomicBool>) {
    let frames = cfg.buffer_frames as usize;
    let channels = cfg.channels.max(1);
    let mut buf = vec![0f32; frames * channels];
    let mut mono = vec![0f32; if recorder.is_some() { frames } else { 0 }];
    let period = Duration::from_secs_f64(frames as f64 / cfg.rate as f64 / (1.0 + cfg.drift_ppm * 1e-6));
    let mut rng = 0x9E37_79B9_7F4A_7C15u64;
    let start = Instant::now() + period;
    let mut n: u32 = 0;
    while !stop.load(Ordering::Relaxed) {
        let nominal = start + period * n;
        let mut target = nominal;
        if cfg.jitter_us > 0 {
            target += Duration::from_micros(next_rand(&mut rng) % (cfg.jitter_us as u64 + 1));
        }
        sleep_until(target);
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let host_ns = host_clock::now_ns();
        let head = engine.head();
        engine.render(host_ns, &mut buf, channels);
        if let Some(r) = &recorder {
            for (m, f) in mono.iter_mut().zip(buf.chunks_exact(channels)) {
                *m = f[0];
            }
            r.push(head, mono.iter().copied());
        }
        n = n.wrapping_add(1);
    }
}

fn run_duplex(cfg: FakeConfig, engine: Engine, signal: Option<Arc<SignalState>>, restarts: Arc<AtomicU64>, stop: Arc<AtomicBool>) {
    let control = cfg.signal_control.clone();
    let input_rate = cfg.input_rate as f64;
    let frames = cfg.buffer_frames as usize;
    let sim_config = SimConfig {
        engine_rate: cfg.rate,
        input_rate: cfg.input_rate,
        out_frames: frames,
        in_frames: frames,
        out_channels: cfg.channels.max(1),
        in_channels: 1,
        delay_sec: cfg.loop_delay_ms / 1000.0,
        loop_gain: cfg.loop_gain,
        in_ppm: cfg.in_ppm,
        host0_ns: host_clock::now_ns(),
        ..SimConfig::ideal(cfg.rate)
    };
    let start = Instant::now();
    let mut sim = SimDuplex::new(sim_config, engine);
    sim.set_input_signal(move |m, t| {
        if let Some(v) = control.at(t, input_rate) {
            return v;
        }
        let Some(sig) = signal.as_ref() else { return 0.0 };
        let mut from = sig.from.load(Ordering::Relaxed);
        if from == u64::MAX {
            if !sig.armed.load(Ordering::Relaxed) {
                return 0.0;
            }
            sig.from.store(m, Ordering::Relaxed);
            from = m;
        }
        sig.data.get((m - from) as usize).copied().unwrap_or(0.0)
    });
    let mut restarted = 0;
    while !stop.load(Ordering::Relaxed) {
        let wanted = restarts.load(Ordering::Acquire);
        while restarted < wanted {
            sim.restart_input();
            restarted += 1;
        }
        let t = sim.next_time_sec();
        sleep_until(start + Duration::from_secs_f64(t));
        if stop.load(Ordering::Relaxed) {
            break;
        }
        sim.step();
    }
}

impl DeviceIo for FakeIo {
    fn open(&mut self, cfg: OpenConfig, make_engine: EngineFactory, events: Sender<DeviceEvent>) -> Result<OpenInfo, DeviceError> {
        if self.running.is_some() {
            return Err(DeviceError::AlreadyOpen);
        }
        // The fake runs at its own configured rate and buffer size; only the devices are read from the config.
        let output = resolve_output(cfg.output_device.as_deref())?;
        self.output = output;
        let choice = cfg.input_device.clone();
        resolve_input(&self.config.inputs, choice.as_deref())?;
        host_clock::init();
        if self.config.rate == 0 || self.config.buffer_frames == 0 {
            return Err(DeviceError::Unsupported("fake device needs a rate and a buffer size".into()));
        }
        let engine = make_engine(self.config.rate);
        let stop = Arc::new(AtomicBool::new(false));
        let duplex = (cfg.input || self.config.duplex).then(|| DuplexState {
            input_open: Arc::new(AtomicBool::new(cfg.input)),
            signal: self.config.input_signal.clone().map(|data| Arc::new(SignalState { data, armed: AtomicBool::new(false), from: AtomicU64::new(u64::MAX) })),
            restarts: Arc::new(AtomicU64::new(0)),
        });
        let join = {
            let (config, recorder, stop) = (self.config.clone(), self.recorder.clone(), Arc::clone(&stop));
            let signal = duplex.as_ref().and_then(|d| d.signal.clone());
            let restarts = duplex.as_ref().map(|d| Arc::clone(&d.restarts)).unwrap_or_default();
            let is_duplex = duplex.is_some();
            std::thread::Builder::new()
                .name("sr-audio-fake".into())
                .spawn(move || if is_duplex { run_duplex(config, engine, signal, restarts, stop) } else { run(config, engine, recorder, stop) })
                .map_err(|e| DeviceError::Backend(e.to_string()))?
        };
        self.running = Some(Running { stop, join });
        self.events = Some(events);
        self.duplex = duplex;
        self.input_choice = choice;
        Ok(self.info())
    }

    fn set_input(&mut self, enabled: bool) -> Result<OpenInfo, DeviceError> {
        match &self.duplex {
            // The simulation keeps feeding the capture half either way; only the reported state changes.
            Some(d) => d.input_open.store(enabled, Ordering::Relaxed),
            None if !enabled => {}
            None => return Err(DeviceError::Unsupported("the fake device runs output only unless opened with input: true".into())),
        }
        Ok(self.info())
    }

    fn set_input_device(&mut self, device: Option<String>) -> Result<OpenInfo, DeviceError> {
        if self.running.is_none() {
            return Err(DeviceError::Backend("the device is not open".into()));
        }
        resolve_input(&self.config.inputs, device.as_deref())?;
        // A change of device is a new input stream: the capture half restarts its input clock, as on a real device.
        if self.input_open() && self.input_choice != device {
            if let Some(d) = &self.duplex {
                d.restarts.fetch_add(1, Ordering::Release);
            }
        }
        self.input_choice = device;
        Ok(self.info())
    }

    fn capture_requested(&mut self) {
        if let Some(sig) = self.duplex.as_ref().and_then(|d| d.signal.as_ref()) {
            sig.from.store(u64::MAX, Ordering::Relaxed);
            sig.armed.store(true, Ordering::Relaxed);
        }
    }

    fn close(&mut self) {
        if let Some(r) = self.running.take() {
            r.stop.store(true, Ordering::Relaxed);
            let _ = r.join.join();
        }
        self.events = None;
        self.duplex = None;
    }

    fn route(&self) -> RouteFacts {
        self.facts()
    }

    fn latency(&self) -> LatencyParts {
        self.parts()
    }
}
