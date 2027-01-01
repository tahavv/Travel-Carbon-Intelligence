import { useState, type FormEvent } from 'react';
import { api } from '../api';

export function Login({
  onDone,
}: {
  onDone: (me: { id: string; email: string; display_name: string }) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api('POST', '/admin/auth/login', { email, password });
      onDone(await api('GET', '/admin/auth/me'));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form className="panel login" onSubmit={submit}>
      <h1>Sign in</h1>
      {error && (
        <div className="banner err" role="alert">
          {error}
        </div>
      )}
      <label>
        Email
        <input
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      <label>
        Password
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      <button type="submit">Sign in</button>
    </form>
  );
}
