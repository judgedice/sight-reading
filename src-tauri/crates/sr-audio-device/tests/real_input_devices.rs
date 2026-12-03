//! Input devices on a real cpal host: listing, opening by id, and changing the input while the engine runs. Runs only with
//! `SR_TEST_REAL_AUDIO=1` (see tools/native/audio-null-sink.sh); otherwise it prints a note and passes. It is a file of its
//! own, so it runs as its own process after `real_audio.rs`: it closes and reopens input streams in quick succession, and
//! in the same process as the loopback test it once left that test with an input that delivered no frames.

use std::sync::mpsc;
use std::sync::{Arc, Mutex};

use sr_audio_core::{engine, EngineConfig, EngineHandle};
use sr_audio_device::cpal_io::CpalIo;
use sr_audio_device::{DeviceIo, OpenConfig};

/// Lists the real input devices, opens each by the id it was listed with and checks the route names that id, then changes
/// the input device while the engine runs. On the PulseAudio null sink this is the sound server's view, not hardware.
#[test]
fn cpal_lists_input_devices_and_opens_them_by_id() {
    if std::env::var("SR_TEST_REAL_AUDIO").as_deref() != Ok("1") {
        eprintln!("note: SR_TEST_REAL_AUDIO is not 1; skipping the real cpal input device test");
        return;
    }
    use sr_audio_device::{list_input_devices, DeviceError};
    let list = list_input_devices().expect("list the input devices");
    eprintln!("input devices: {list:?}");
    assert!(!list.is_empty(), "the null sink's monitor is an input");
    let open = |cfg: OpenConfig| {
        let slot: Arc<Mutex<Option<EngineHandle>>> = Arc::new(Mutex::new(None));
        let slot2 = Arc::clone(&slot);
        let (tx, _rx) = mpsc::channel();
        let mut io = CpalIo::new();
        let r = io.open(
            cfg,
            Box::new(move |rate| {
                let (e, h) = engine(EngineConfig::new(rate));
                *slot2.lock().unwrap() = Some(h);
                e
            }),
            tx,
        );
        (io, r, slot)
    };
    // Each listed device that opens as an input names itself in the route; one that cannot open is skipped (a pseudo device).
    let mut opened = Vec::new();
    for d in &list {
        let (mut io, r, _slot) = open(OpenConfig { input: true, input_device: Some(d.id.clone()), ..OpenConfig::default() });
        match r {
            Ok(info) => {
                assert_eq!(info.route.input_uid.as_deref(), Some(d.id.as_str()), "the route names the device asked for");
                opened.push(d.id.clone());
            }
            Err(e) => eprintln!("input {} did not open: {e}", d.id),
        }
        io.close();
    }
    assert!(!opened.is_empty(), "at least one listed input opens");
    // A device that is not there: the open fails with the device named, and nothing is left open.
    let (mut io, r, _slot) = open(OpenConfig { input: true, input_device: Some("no-such-device".into()), ..OpenConfig::default() });
    assert_eq!(r.err(), Some(DeviceError::InputNotFound("no-such-device".into())));
    io.close();
    // Change the input device while the engine runs: the output keeps going, the input reopens on the new device.
    let first = opened[0].clone();
    let (mut io, r, _slot) = open(OpenConfig { input: true, input_device: Some(first.clone()), ..OpenConfig::default() });
    r.expect("open");
    let info = io.set_input_device(None).expect("back to the default");
    assert!(info.in_frames.is_some() && info.route.input_uid.is_some());
    let info = io.set_input_device(Some(first.clone())).expect("the first again");
    assert_eq!(info.route.input_uid.as_deref(), Some(first.as_str()));
    assert_eq!(io.set_input_device(Some("no-such-device".into())).err(), Some(DeviceError::InputNotFound("no-such-device".into())));
    assert_eq!(io.route().input_uid.as_deref(), Some(first.as_str()), "a refused change leaves the old input");
    io.close();
}
