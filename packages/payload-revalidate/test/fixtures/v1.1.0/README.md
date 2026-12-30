`requests.json` holds signed requests that version 1.1.0 sent for the `targets` next to them, with the secret `fixture-secret`.
`handler.mjs` is the receiver of the published version 1.1.0, without its source map line.
Nobody edits these files: they prove that the present version works with a side that still runs 1.1.0.
