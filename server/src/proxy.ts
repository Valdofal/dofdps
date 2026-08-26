// À importer en tout premier dans index.ts : le `fetch` natif de Node (undici) ne respecte pas
// HTTPS_PROXY/HTTP_PROXY tout seul, contrairement à curl. On configure explicitement le
// dispatcher global si une variable de proxy est présente dans l'environnement (utile en sandbox
// comme derrière un proxy d'entreprise classique).
import { ProxyAgent, setGlobalDispatcher } from "undici";

const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
if (proxyUrl) {
  setGlobalDispatcher(new ProxyAgent(proxyUrl));
  console.log(`[proxy] fetch routé via ${proxyUrl}`);
}
