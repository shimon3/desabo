// Cloudflare Pages Functions : mêmes routes /api que le Worker (sans le navigateur Browser Run).
import { handleApi } from "../../src/api.js";
export const onRequest = ({ request, env }) => handleApi(request, env);
