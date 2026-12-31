---
"@nexload-sdk/payment": patch
---

Store the references that a callback brings (`providerRef` of `parseCallback`) before the provider is asked. Before, they were stored with the result of the verify, so they were lost when API ended in between, and a provider that needs them could not be asked again. CMS and API can be updated in any order.
