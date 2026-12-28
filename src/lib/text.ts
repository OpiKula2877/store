// Cleaning of what people write, before anything else looks at it.

// Invisible characters and the ones that turn the direction of writing around.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export const oneLine = (v: unknown) => (typeof v === 'string' ? v.replace(HIDDEN, '').replace(/\s+/g, ' ').trim() : '');
export const manyLines = (v: unknown) => (typeof v === 'string' ? v.replaceAll('\r\n', '\n').replace(HIDDEN, '').trim() : '');
