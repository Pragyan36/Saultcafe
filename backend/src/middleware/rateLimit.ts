import rateLimit from 'express-rate-limit';
import { isTest } from '../config/env.js';

const json = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });

const make = (windowMin: number, limit: number, message: string) =>
  rateLimit({
    windowMs: windowMin * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: json(message),
    // Tests exercise limits explicitly through `strictLimiterForTests`.
    skip: () => isTest && process.env.RATE_LIMIT_IN_TESTS !== '1',
  });

export const globalLimiter = make(15, 600, 'Too many requests. Please slow down.');
export const authLimiter = make(15, 10, 'Too many sign-in attempts. Try again in 15 minutes.');
export const passwordResetLimiter = make(60, 5, 'Too many reset requests. Try again later.');
export const publicWriteLimiter = make(15, 20, 'Too many submissions. Please try again later.');
