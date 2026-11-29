import type { Quotation } from './quotation.entity';
import type { OrderRecipient } from '../../notifications/domain/order-recipient.port';

/**
 * How the approval email is worded. The use case knows what goes into the
 * message and when it is sent; how it reads — subject line, layout, copy — is
 * the adapter's business, so changing it never touches application/.
 *
 * Synchronous on purpose: composing is turning data into text, with nothing
 * to wait on. Sending is EmailSender's job.
 */
export interface QuotationEmailComposerProps {
  quotation: Quotation;
  recipient: OrderRecipient;
  // The decision page, token included. Each button adds the answer it
  // stands for; the page still asks the customer to confirm it.
  decisionUrl: string;
}

export interface QuotationEmailComposerResponse {
  subject: string;
  html: string;
}

export interface QuotationEmailComposer {
  composeEmail(
    data: QuotationEmailComposerProps,
  ): QuotationEmailComposerResponse;
}

export const QUOTATION_EMAIL_COMPOSER = Symbol('QUOTATION_EMAIL_COMPOSER');
