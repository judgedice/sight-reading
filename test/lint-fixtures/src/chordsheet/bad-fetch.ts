// expect: no-restricted-globals
export const load = (): Promise<Response> => fetch('model.bin');
