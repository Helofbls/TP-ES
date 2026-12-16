import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import AuthLayout from './AuthLayout';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const RESEND_COOLDOWN = 30; // segundos de espera entre envios

const ForgotPassword = ({ onBackToLogin }) => {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Contagem decrescente: retira 1 segundo de cada vez até chegar a 0
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Usado tanto no primeiro envio como no "Resend link"
  const sendLink = async () => {
    setError('');
    setIsSubmitting(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
      setCooldown(RESEND_COOLDOWN);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendLink();
  };

  return (
    <AuthLayout>
      <div className="mb-8">
        <h2 className="text-[26px] font-semibold leading-8 text-[#17181c]">Recover password</h2>
        <p className="text-sm text-slate-500">
          Enter the email of your account and we will send you a link to choose a new password.
        </p>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
          {error}
        </div>
      )}

      {sent ? (
        <div className="space-y-4">
          <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800">
            If an account exists for <strong>{email}</strong>, we sent a recovery link. Check your inbox.
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={sendLink}
            disabled={cooldown > 0 || isSubmitting}
            className="w-full"
          >
            {cooldown > 0
              ? `Resend link in ${cooldown}s`
              : isSubmitting
              ? 'Sending...'
              : 'Resend link'}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="bg-white"
            />
          </div>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-[#1D4ED8] hover:bg-blue-700 text-white"
          >
            {isSubmitting ? 'Sending...' : 'Recover password'}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-xs text-slate-600">
        <button
          type="button"
          onClick={onBackToLogin}
          className="font-semibold text-[#1D4ED8] hover:underline"
        >
          ← Back to Login
        </button>
      </p>
    </AuthLayout>
  );
};

export default ForgotPassword;