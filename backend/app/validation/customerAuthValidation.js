import Joi from "joi";

export const sendSignupOtpSchema = Joi.object({
  name: Joi.string()
    .trim()
    .min(2)
    .max(80)
    .pattern(/^[^<>]+$/)
    .messages({ "string.pattern.base": "Name cannot contain < or > characters" })
    .required(),
  phone: Joi.string().trim().min(7).max(24).required(),
  email: Joi.string().trim().lowercase().email().allow("", null).optional(),
  agreedToTerms: Joi.boolean().optional(),
});

export const sendLoginOtpSchema = Joi.object({
  phone: Joi.string().trim().min(7).max(24).required(),
});

export const verifyOtpSchema = Joi.object({
  phone: Joi.string().trim().min(7).max(24).required(),
  otp: Joi.string().trim().pattern(/^\d{4,8}$/).required(),
  referralCode: Joi.string().trim().allow("", null).optional(),
});

export const sendLoginOtpEmailSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
});

export const verifyLoginOtpEmailSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
  otp: Joi.string().trim().pattern(/^\d{4}$/).required(),
});

export function validateSchema(schema, payload) {
  const { error, value } = schema.validate(payload, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (!error) return value;
  const err = new Error(error.details.map((item) => item.message).join("; "));
  err.statusCode = 400;
  throw err;
}
