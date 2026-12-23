import assert from "node:assert/strict";

export function matchObject(actual, expected) {
  assert.equal(typeof actual, "object");
  assert.notEqual(actual, null);
  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(actual[key], value);
  }
}

export function includesAll(actual, expected) {
  for (const item of expected) {
    assert.ok(actual.includes(item), `expected array to include ${JSON.stringify(item)}`);
  }
}
