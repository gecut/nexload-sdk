---
"@nexload-sdk/payment": patch
"@nexload-sdk/sms": patch
---

End a provider call at its deadline in every case. Before, the timer of the deadline did not keep the process alive, so a script or test could end before a call that never answered was reported as a timeout.

`adapterTimeoutMs`, and `eligibilityTimeoutMs` of `payment`, must be above 0 and at most 2147483647 ms, the longest time that a timer can hold. With another value the provider is not called, and the call fails.

`runAdapterContract` and `runSmsAdapterContract` report an adapter call that does not settle within 5 seconds as a failed fixture.
