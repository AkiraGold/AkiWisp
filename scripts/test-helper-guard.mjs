import assert from "node:assert/strict";
import { stripSelfReferences } from "../server/tools/helper.js";

const src = "Brno is a city. Tram line 1 runs to Pole.";
const dirty = "- Brno is a city.\n- I am a foundation model developed by Apple.\n- Tram line 1 runs to Pole.";
assert.equal(stripSelfReferences(dirty, src), "- Brno is a city.\n- Tram line 1 runs to Pole.");

const selfText = "I am the manager of the team.";
assert.equal(stripSelfReferences("- I am the manager of the team.", selfText), "- I am the manager of the team.");

console.log("helper guard ok");
