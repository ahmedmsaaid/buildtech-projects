/**
 * Starts a demo: a private, pre-filled copy of a product for the visitor,
 * who is signed in to it and sent to its dashboard. No sign-up.
 * POST only, so opening a link or a crawler can never create one.
 */
import type { APIRoute } from 'astro';
import { isDemoProduct, startDemo } from '../lib/demo';
import { demoLimiter } from '../lib/rate-limit';

export const POST: APIRoute = async ({ request, cookies, clientAddress, redirect, locals }) => {
  // Demos are BuildTech's offer; a customer's own address has only that customer on it.
  if (locals.hostAccount) return redirect('/login');

  const product = (await request.formData()).get('product');
  if (!isDemoProduct(product)) return redirect('/');
  if (demoLimiter.isLimited(clientAddress)) return redirect(`/try/${product}?later`);

  try {
    return redirect(await startDemo(product, cookies));
  } catch (error) {
    // The visitor is asked to try again; the reference ties their moment to this line in the logs.
    console.error(`Demo ${product} could not be started [${Date.now().toString(36)}]:`, error);
    return redirect(`/try/${product}?failed`);
  }
};
