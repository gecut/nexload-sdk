---
"@nexload-sdk/healthcheck-next": minor
---

IP and CIDR protection now takes the client address from the right end of the proxy header instead of the first entry, which a client could forge. Deployments behind two proxies (for example CDN then nginx) must set `trustedProxyHops: 2`; the default is `1`.
