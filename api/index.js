/** Mọi yêu cầu /api trên Vercel. */
import { createApi, sendError } from '../src/server/api.js';
import { getServices } from '../src/server/serverless.js';

export default async function handleApi(request, response) {
  try {
    const api = createApi({ ...(await getServices()), trustProxy: true });
    await api(request, response);
  } catch (error) {
    sendError(response, error);
  }
}
