import { useEffect, useRef, useState, type FormEvent } from 'react';

type Session = { id: string; createdAt: string; expiresAt: string; current: boolean };
type AccountApi = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
type Props = { api: AccountApi; onSignedOut: () => void };
type Operation = 'sessions' | 'export' | 'password' | 'delete' | 'revoke';
type Feedback = { key: Operation; message: string; failed?: boolean };

const confirmation = 'УДАЛИТЬ';
const datetime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
function dateLabel(s: string) {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? 'Неизвестно' : datetime.format(d);
}
const messageOf = (error: unknown) =>
  error instanceof Error && error.message !== 'Failed to fetch'
    ? error.message
    : 'Не удалось связаться с сервером. Проверь подключение и попробуй снова.';

function download(data: unknown) {
  const href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = 'skilltools-account.json';
  document.body.append(link);
  try { link.click(); }
  finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(href), 10_000); }
}

export default function AccountSecurity({ api, onSignedOut }: Props) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [pending, setPending] = useState<Operation | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [opened, setOpened] = useState(false);
  const [typed, setTyped] = useState('');
  const [sessionLoadError, setSessionLoadError] = useState('');
  const request = useRef<Operation | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setInitialLoading(true);
    api<Session[]>('/auth/sessions').then(list => {
      if (!cancelled) { setSessions(list); setInitialLoading(false); }
    }, error => {
      if (!cancelled) { setSessionLoadError(messageOf(error)); setInitialLoading(false); }
    });
    return () => { cancelled = true; };
  }, [api]);

  async function run(key: Operation, operation: () => Promise<void>) {
    if (request.current !== null) return;
    request.current = key;
    setPending(key);
    setFeedback(null);
    try { await operation(); }
    catch (error) {
      if (mounted.current) setFeedback({ key, failed: true, message: messageOf(error) });
    } finally {
      request.current = null;
      if (mounted.current) setPending(null);
    }
  }

  async function loadSessions() {
    setSessionLoadError('');
    await run('sessions', async () => {
      const list = await api<Session[]>('/auth/sessions');
      if (mounted.current) setSessions(list);
    });
  }

  function revoke(session: Session) {
    void run('revoke', async () => {
      await api('/auth/sessions/' + encodeURIComponent(session.id), 'DELETE');
      if (session.current) onSignedOut();
      else if (mounted.current) {
        setSessions(list => list?.filter(s => s.id !== session.id) ?? null);
        setFeedback({ key: 'revoke', message: 'Сеанс завершён.' });
      }
    });
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current !== null) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get('currentPassword') ?? '');
    const newPassword = String(values.get('newPassword') ?? '');
    const repeatedPassword = String(values.get('repeatPassword') ?? '');
    if (newPassword !== repeatedPassword) {
      setFeedback({ key: 'password', failed: true, message: 'Новые пароли не совпадают.' });
      return;
    }
    if (newPassword === currentPassword || new TextEncoder().encode(newPassword).length > 128) {
      setFeedback({ key: 'password', failed: true, message: newPassword === currentPassword
        ? 'Новый пароль должен отличаться от текущего.'
        : 'Новый пароль занимает больше 128 байт. Попробуй более короткий пароль.' });
      return;
    }
    form.reset();
    void run('password', async () => {
      await api('/auth/change-password', 'POST', { currentPassword, newPassword });
      if (!mounted.current) return;
      setFeedback({ key: 'password', message: 'Пароль изменён. Остальные сеансы завершены.' });
      // Session rotation was already committed even if the follow-up list does not load.
      setSessions(null);
      setSessionLoadError('');
      try {
        const list = await api<Session[]>('/auth/sessions');
        if (mounted.current) setSessions(list);
      } catch (error) {
        if (mounted.current) setSessionLoadError(messageOf(error));
      }
    });
  }

  function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current !== null || typed !== confirmation) return;
    const form = event.currentTarget;
    const currentPassword = String(new FormData(form).get('currentPassword') ?? '');
    const passwordInput = form.elements.namedItem('currentPassword');
    if (passwordInput instanceof HTMLInputElement) passwordInput.value = '';
    void run('delete', async () => {
      await api('/me', 'DELETE', { currentPassword });
      onSignedOut();
    });
  }

  const busy = pending !== null || initialLoading;
  const note = (...keys: Operation[]) => feedback && keys.includes(feedback.key)
    ? <p className={feedback.failed ? 'notice' : 'feedback'} role={feedback.failed ? 'alert' : 'status'}>{feedback.message}</p>
    : null;

  return <section aria-labelledby="account-security-heading">
    <h2 id="account-security-heading">Аккаунт и безопасность</h2>
    <section aria-labelledby="account-sessions-heading">
      <div className="panel-heading">
        <h3 id="account-sessions-heading">Активные сеансы</h3>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void loadSessions()}>
          {pending === 'sessions' ? 'Обновляю…' : 'Обновить'}
        </button>
      </div>
      {sessionLoadError && <p className="notice" role="alert">{sessionLoadError}</p>}
      {(initialLoading || pending === 'sessions') && <p role="status">Загружаю список…</p>}
      {sessions?.length === 0 && <p>Нет активных сеансов.</p>}
      {!!sessions?.length && <ul className="status-grid" aria-label="Активные сеансы аккаунта">
        {sessions.map(session => <li key={session.id}>
          <strong>{session.current ? 'Этот браузер' : 'Другой сеанс'}</strong>
          <div>Создан: <time dateTime={session.createdAt}>{dateLabel(session.createdAt)}</time></div>
          <div>Истекает: <time dateTime={session.expiresAt}>{dateLabel(session.expiresAt)}</time></div>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => revoke(session)}
            aria-label={session.current ? 'Выйти из аккаунта на этом устройстве' : `Завершить сеанс от ${dateLabel(session.createdAt)}`}>
            {session.current ? 'Выйти здесь' : 'Завершить'}
          </button>
        </li>)}
      </ul>}
      {note('sessions', 'revoke')}
    </section>
    <section aria-labelledby="account-password-heading">
      <h3 id="account-password-heading">Сменить пароль</h3>
      <p>Смена пароля завершит остальные сеансы. Этот браузер останется в аккаунте.</p>
      <form onSubmit={changePassword}>
        <div className="form-grid">
          <label className="form-field"><span>Текущий пароль</span><input type="password" autoComplete="current-password" name="currentPassword" required disabled={busy}/></label>
          <label className="form-field"><span>Новый пароль</span><input type="password" autoComplete="new-password" name="newPassword" required minLength={8} maxLength={128} disabled={busy}/></label>
          <label className="form-field"><span>Повтори новый пароль</span><input type="password" autoComplete="new-password" name="repeatPassword" required minLength={8} maxLength={128} disabled={busy}/></label>
        </div>
        <p><button className="secondary-button" type="submit" disabled={busy}>{pending === 'password' ? 'Сохраняю…' : 'Сменить пароль'}</button></p>
      </form>
      {note('password')}
    </section>
    <section aria-labelledby="account-export-heading">
      <h3 id="account-export-heading">Мои данные</h3>
      <p>В JSON входят профиль и игровой прогресс, без паролей и токенов. Не публикуй файл, если не хочешь раскрывать свой адрес почты.</p>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => void run('export', async () => {
        const result = await api<unknown>('/me/export', 'POST');
        if (mounted.current) {
          download(result);
          setFeedback({ key: 'export', message: 'Браузер получил файл skilltools-account.json.' });
        }
      })}>{pending === 'export' ? 'Готовлю файл…' : 'Скачать мои данные'}</button>
      {note('export')}
    </section>
    <section aria-labelledby="account-delete-heading">
      <h3 id="account-delete-heading">Удалить аккаунт</h3>
      <p>Удаление необратимо. Будут удалены твой аккаунт, все миры и весь игровой прогресс.</p>
      {!opened ? <button className="secondary-button" type="button" disabled={busy} onClick={() => {
        setFeedback(null);
        setOpened(true);
      }}>Открыть подтверждение</button> : <form onSubmit={deleteAccount}>
        <div className="form-grid">
          <label className="form-field"><span>Текущий пароль</span><input type="password" name="currentPassword" autoComplete="current-password" required disabled={busy}/></label>
          <label className="form-field"><span>Напечатай «{confirmation}» для подтверждения</span>
            <input type="text" value={typed} onChange={event => setTyped(event.currentTarget.value)} autoComplete="off" spellCheck={false} required disabled={busy}/></label>
        </div>
        <p><button className="secondary-button" type="button" disabled={busy} onClick={() => {
          setOpened(false);
          setTyped('');
          setFeedback(null);
        }}>Отмена</button>{' '}
        <button className="gold-button" type="submit" disabled={busy || typed !== confirmation}>
          {pending === 'delete' ? 'Удаляю…' : 'Удалить аккаунт навсегда'}
        </button></p>
      </form>}
      {note('delete')}
    </section>
    <p>Вход через сторонние аккаунты и восстановление пароля по почте пока недоступны.</p>
  </section>;
}
