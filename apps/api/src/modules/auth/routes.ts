import { ChangePassword, Me, SignIn, SignUp, UpdateMe } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { listForUser } from '../workspaces/service.ts';
import { clearSessionCookie, setSessionCookie } from './cookie.ts';
import * as auth from './service.ts';

const tag = 'Account';
const me = async (user: { id: string; name: string; email: string }) => ({ id: user.id, name: user.name, email: user.email, workspaces: await listForUser(user.id) });

export const authRoutes = [
  route({ method: 'post', path: '/auth/sign-up', access: 'public', limited: true, tag, summary: 'Create an account and sign in', body: SignUp, response: Me, status: 201 }, async ({ body, res, now }) => {
    const { token, userId } = await auth.signUp(body, now);
    setSessionCookie(res, token);
    return me({ id: userId, name: body.name, email: body.email });
  }),
  route({ method: 'post', path: '/auth/sign-in', access: 'public', limited: true, tag, summary: 'Sign in', body: SignIn, response: Me }, async ({ body, res, now }) => {
    const { token } = await auth.signIn(body, now);
    setSessionCookie(res, token);
    return me((await auth.authenticate(token, now)).user);
  }),
  route({ method: 'post', path: '/auth/sign-out', access: 'user', tag, summary: 'End the current session' }, async ({ session, res }) => {
    await auth.signOut(session);
    clearSessionCookie(res);
  }),
  route({ method: 'get', path: '/me', access: 'user', tag, summary: 'The signed-in person and their workspaces', response: Me }, ({ session }) => me(session.user)),
  route({ method: 'patch', path: '/me', access: 'user', tag, summary: 'Change your name', body: UpdateMe, response: Me }, async ({ session, body }) => me(await auth.rename(session.user.id, body.name))),
  route({ method: 'post', path: '/me/password', access: 'user', limited: true, tag, summary: 'Change your password and end your other sessions', body: ChangePassword }, ({ session, body }) => auth.changePassword(session, body)),
];
