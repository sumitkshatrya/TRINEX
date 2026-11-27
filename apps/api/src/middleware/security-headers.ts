import { Request, Response, NextFunction } from 'express';

export function securityHeadersMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    // 1. Remove Express fingerprint
    res.removeHeader('X-Powered-By');

    // 2. Prevent MIME-sniffing
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // 3. Prevent Clickjacking
    res.setHeader('X-Frame-Options', 'DENY');

    // 4. Legacy XSS filter
    res.setHeader('X-XSS-Protection', '1; mode=block');

    // 5. Referrer policy
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // 6. Permissions policy (restricts sensitive browser features except authorized)
    res.setHeader(
      'Permissions-Policy',
      'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), payment=(), usb=()'
    );

    // 7. HSTS (Strict-Transport-Security) for HTTPS connections
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }

    next();
  };
}
