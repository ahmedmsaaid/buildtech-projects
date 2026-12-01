/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly DATABASE_URL?: string;
  readonly INTERNAL_API_SECRET?: string;
}

declare namespace App {
  /** Set by the middleware; see src/middleware.ts. */
  interface Locals {
    /** On every product dashboard page, and on /suspended. */
    user: import('./lib/auth').StaffUser;
    account: import('./lib/accounts').Account;
    /** Set when the visitor came through a customer's own address rather than the platform's. */
    hostAccount?: import('./lib/accounts').HostAccount;
    /** On the clinic dashboard (/admin). */
    clinic: import('./lib/clinics').Clinic;
    /** On the restaurant dashboard (/restaurant). */
    restaurant: import('./lib/restaurants').Restaurant;
    /** On the gym dashboard (/gym). */
    gym: import('./lib/gyms').Gym;
    /** On the tutoring centre dashboard (/center). */
    center: import('./lib/centers').Center;
    /** On the WhatsApp store dashboard (/store). */
    store: import('./lib/stores').Store;
  }
}
