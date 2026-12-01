/** How to reach BuildTech, for every page of the platform that says so. */

export const WHATSAPP_NUMBER = '201020183845';
export const CONTACT_EMAIL = 'buildtech.software@gmail.com';

/** A link that opens WhatsApp with a message already typed. */
export const whatsappLink = (message: string): string => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
