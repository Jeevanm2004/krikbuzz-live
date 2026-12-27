import { Router } from 'express';
import { pool } from '../db/pool.js';
import { hashPassword, signJwt, verifyPassword, type UserRole } from '../auth/crypto.js';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';

export const authRouter = Router();

authRouter.post('/signup', async (req, res) => {
  try {
    const { email, password, name } = req.body as {
      email?: unknown;
      password?: unknown;
      name?: unknown;
    };

    if (typeof email !== 'string' || !email.includes('@') || email.trim().length < 5) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 60) {
      res.status(400).json({ error: 'Name is required (1-60 characters)' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    const existing = await pool.query(`SELECT id FROM users WHERE email = $1`, [normalizedEmail]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    // Server-enforced role: signup ALWAYS creates a 'fan' regardless of request payload
    const enforcedRole: UserRole = 'fan';
    const passwordHash = hashPassword(password);

    const { rows } = await pool.query(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role, created_at`,
      [normalizedEmail, trimmedName, passwordHash, enforcedRole]
    );

    const user = rows[0] as { id: string; email: string; name: string; role: UserRole };
    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    });

    res.status(201).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: unknown; password?: unknown };
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { rows } = await pool.query(
      `SELECT id, email, name, password_hash, role FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    if (rows.length === 0) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const row = rows[0] as {
      id: string;
      email: string;
      name: string;
      password_hash: string;
      role: UserRole;
    };

    if (!verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signJwt({
      sub: row.id,
      email: row.email,
      name: row.name,
      role: row.role
    });

    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({
    user: {
      id: req.user!.sub,
      email: req.user!.email,
      name: req.user!.name,
      role: req.user!.role
    }
  });
});
