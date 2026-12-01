import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_SENDER } from '../../notifications/domain/email-sender.port';
import type { EmailSender } from '../../notifications/domain/email-sender.port';
import { QuotationNotFoundError } from '../domain/errors/quotation-not-found.error';
import { RecipientUnreachableError } from '../domain/errors/recipient-unreachable.error';
import { ORDER_RECIPIENT_QUERY } from '../../notifications/domain/order-recipient.port';
import type { OrderRecipientQuery } from '../../notifications/domain/order-recipient.port';
import { Quotation } from '../domain/quotation.entity';
import { QUOTATION_REPOSITORY } from '../domain/quotation.repository';
import type { QuotationRepository } from '../domain/quotation.repository';
import { QUOTATION_EMAIL_COMPOSER } from '../domain/quotation-email-composer.port';
import type { QuotationEmailComposer } from '../domain/quotation-email-composer.port';

function stripTrailingSlashes(value: string): string {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end--;
  }

  return value.slice(0, end);
}

/**
 * Mints an approval link and emails it to the customer.
 *
 * Running it again rotates the token: the previous link stops working. That is
 * forced by storing only a hash — the old value cannot be recovered to be sent
 * a second time — and it is the safer behaviour anyway, since a resend usually
 * means the first link went somewhere it should not have.
 */
@Injectable()
export class SendQuotationApprovalEmailUseCase {
  constructor(
    @Inject(QUOTATION_REPOSITORY)
    private readonly quotationRepository: QuotationRepository,
    @Inject(ORDER_RECIPIENT_QUERY)
    private readonly recipients: OrderRecipientQuery,
    @Inject(EMAIL_SENDER)
    private readonly emailSender: EmailSender,
    @Inject(QUOTATION_EMAIL_COMPOSER)
    private readonly emailComposer: QuotationEmailComposer,
    private readonly config: ConfigService,
  ) {}

  async execute(quotationId: string): Promise<Quotation> {
    const quotation = await this.quotationRepository.findById(quotationId);
    if (!quotation) {
      throw new QuotationNotFoundError(quotationId);
    }

    const recipient = await this.recipients.findForServiceOrder(
      quotation.serviceOrderId,
    );
    if (!recipient) {
      throw new RecipientUnreachableError(quotation.serviceOrderId);
    }

    const rawToken = quotation.issueApprovalToken();
    // Persisted before the message goes out. The reverse order would let a
    // customer click a link whose token was never stored.
    await this.quotationRepository.save(quotation);

    const baseUrl = this.config.getOrThrow<string>('APP_BASE_URL');
    const decisionUrl = `${stripTrailingSlashes(baseUrl)}/quotations/decision?token=${encodeURIComponent(rawToken)}`;

    const { subject, html } = this.emailComposer.composeEmail({
      quotation,
      recipient,
      decisionUrl,
    });

    await this.emailSender.send({
      to: recipient.email,
      toName: recipient.name,
      subject,
      html,
      tag: `${quotation.serviceOrderId}--awaiting_approval`,
    });

    // Only after the provider accepted it. A send that threw leaves this null,
    // which is how a swallowed failure stays visible.
    quotation.markApprovalEmailSent();
    await this.quotationRepository.save(quotation);

    return quotation;
  }
}
