import assert from "node:assert/strict";
import { applyDiscount } from "../src/discount.js";

assert.equal(applyDiscount(100, 0.1), 90);
