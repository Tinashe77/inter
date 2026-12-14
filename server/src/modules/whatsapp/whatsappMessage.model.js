import mongoose from 'mongoose';

const whatsappMessageSchema = new mongoose.Schema({
  metaMessageId: { type: String, required: true, unique: true, index: true },
  provider: { type: String, default: 'meta-cloud-api' },
  recipientWaId: String,
  recipientName: String,
  patientName: String,
  labNumber: String,
  iohNumber: String,
  shareUrl: String,
  createdBy: { type: String, index: true },
  source: { type: String, enum: ['single', 'bulk', 'retry'], default: 'single' },
  recipientVerified: { type: Boolean, default: false },
  retryOfMessageId: String,
  status: String,
  statusTimestamp: Date,
  conversationId: String,
  pricingCategory: String,
  errorCode: String,
  errorMessage: String,
  webhookPayload: mongoose.Schema.Types.Mixed
}, { timestamps: true });

export const WhatsAppMessage = mongoose.model('WhatsAppMessage', whatsappMessageSchema);
