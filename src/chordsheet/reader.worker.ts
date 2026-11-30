/// <reference lib="webworker" />
/** Default page-reader worker: the guitar package's chord grammar. An app can add its own worker file with another grammar. */
import { guitarGrammar } from './guitar-grammar.ts';
import { serveReader, type WorkerScopeLike } from './worker-core.ts';

// `performance` is the worker's own clock; it only times the stages for diagnostics.
serveReader(self as unknown as WorkerScopeLike, guitarGrammar, () => self.performance.now());
