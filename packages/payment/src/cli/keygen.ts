#!/usr/bin/env node
import { generateSealKeyPair } from "../seal/seal.js";

const pair = generateSealKeyPair();
process.stdout.write(
  [
    `PAYMENT_SEAL_PUBLIC_KEY=${pair.publicKey}`,
    `PAYMENT_SEAL_KEY_ID=${pair.keyId}`,
    `PAYMENT_SEAL_PRIVATE_KEY=${pair.privateKey}`,
    "",
  ].join("\n"),
);
