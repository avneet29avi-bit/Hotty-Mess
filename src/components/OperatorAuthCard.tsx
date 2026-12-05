import { FormEvent, useState } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import { OperatorUserDTO } from '../types';
import { api } from '../lib/api';

interface OperatorAuthCardProps {
  needsSetup: boolean;
  authError: string | null;
  subtitle?: string;
  onAuthenticated: (operator: OperatorUserDTO) => void;
}

export function OperatorAuthCard({
  needsSetup,
  authError: initialError,
  subtitle,
  onAuthenticated,
}: OperatorAuthCardProps) {
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const errorMessage = localError || initialError;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    try {
      const res = needsSetup
        ? await api.setupOperator({
            name: nameInput.trim(),
            email: emailInput.trim(),
            password: passwordInput,
          })
        : await api.loginOperator({
            email: emailInput.trim(),
            password: passwordInput,
          });
      setPasswordInput('');
      onAuthenticated(res.operator);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-zinc-800 bg-[#111116] p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-red-500">
            <Lock className="h-4 w-4" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Kitchen Staff Access
            </span>
          </div>
          <h1
            className="text-3xl font-extrabold tracking-wide text-white uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {needsSetup ? 'Claim Operator Account' : 'Operator Sign In'}
          </h1>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {needsSetup
              ? 'No operator credentials are configured yet. Create the operator login to manage kitchen orders and stock.'
              : subtitle ||
                'Sign in with your operator email and password to manage orders, prep counts, and menu availability.'}
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200"
          >
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSetup && (
            <div className="space-y-1.5">
              <label htmlFor="op-name" className="block text-xs font-medium text-zinc-200">
                Operator Name
              </label>
              <input
                id="op-name"
                type="text"
                required
                minLength={2}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Kitchen Lead"
                className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="op-email" className="block text-xs font-medium text-zinc-200">
              Operator Email
            </label>
            <input
              id="op-email"
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="operator@hotmess.local"
              className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="op-password" className="block text-xs font-medium text-zinc-200">
              Password
            </label>
            <input
              id="op-password"
              type="password"
              required
              minLength={needsSetup ? 6 : 1}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Enter password"
              className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? 'Please wait...'
              : needsSetup
                ? 'Create Operator Login'
                : 'Sign In to Kitchen'}
          </button>
        </form>
      </div>
    </section>
  );
}
