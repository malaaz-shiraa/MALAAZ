import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api } from '../api/client.js';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES_HINT,
  isPasswordRejection,
  passwordProblem,
} from '../lib/password-policy.js';
import { FormDialog } from './ui/Dialog.jsx';
import { Field, PasswordInput } from './ui/Field.jsx';
import { useToast } from './ui/Toast.jsx';

// The server revokes every session of the account (this one too), so a
// successful change ends here with a fresh sign-in.
export function ChangePasswordDialog({ open, onClose, username }) {
  const [localError, setLocalError] = useState('');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const change = useMutation({
    mutationFn: api.changePassword,
    onSuccess() {
      queryClient.setQueryData(['staff-session'], null);
      toast.success(
        'تم تغيير كلمة المرور',
        'أُنهيت كل الجلسات المفتوحة. سجّل الدخول بكلمة المرور الجديدة.',
      );
      navigate('/staff/login');
    },
  });
  const serverError = !change.isError
    ? undefined
    : change.error?.code === 'INVALID_CREDENTIALS'
      ? 'كلمة المرور الحالية غير صحيحة.'
      : isPasswordRejection(change.error, 'newPassword')
        ? `كلمة المرور الجديدة لا تستوفي الشروط: ${PASSWORD_RULES_HINT}`
        : 'تعذر تغيير كلمة المرور. حاول مرة أخرى.';

  function submit(form) {
    const currentPassword = form.get('currentPassword');
    const newPassword = form.get('newPassword');
    const newPasswordConfirmation = form.get('newPasswordConfirmation');
    if (newPassword !== newPasswordConfirmation) {
      setLocalError('كلمتا المرور الجديدتان غير متطابقتين.');
      return;
    }
    if (newPassword === currentPassword) {
      setLocalError('اختر كلمة مرور مختلفة عن الحالية.');
      return;
    }
    const problem = passwordProblem(newPassword, username);
    setLocalError(problem);
    if (problem) return;
    change.mutate({ currentPassword, newPassword, newPasswordConfirmation });
  }

  return (
    <FormDialog
      open={open}
      onClose={() => {
        if (change.isPending) return;
        setLocalError('');
        change.reset();
        onClose();
      }}
      title="تغيير كلمة المرور"
      description="بعد التغيير تُغلق كل الجلسات المفتوحة لحسابك، وتسجّل الدخول من جديد."
      submitLabel="تغيير كلمة المرور"
      loading={change.isPending}
      error={localError || serverError}
      onSubmit={submit}
    >
      <Field label="كلمة المرور الحالية" htmlFor="current-password" required>
        <PasswordInput
          id="current-password"
          name="currentPassword"
          required
          autoComplete="current-password"
        />
      </Field>
      <Field
        label="كلمة المرور الجديدة"
        htmlFor="changed-password"
        required
        hint={PASSWORD_RULES_HINT}
      >
        <PasswordInput
          id="changed-password"
          name="newPassword"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          aria-describedby="changed-password-hint"
        />
      </Field>
      <Field
        label="تأكيد كلمة المرور الجديدة"
        htmlFor="changed-password-confirmation"
        required
      >
        <PasswordInput
          id="changed-password-confirmation"
          name="newPasswordConfirmation"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
        />
      </Field>
    </FormDialog>
  );
}
