import { mount } from 'lithent';
import { useBlocker } from '@lithent/router';
import type { RouteProps } from '@lithent/router';
import { ConfirmLeave } from '@/components/ConfirmLeave';
import { getJson, sendJson } from '@/data/api';
import { showToast } from '@/data/toasts';

type Profile = { name: string; email: string };

export const loader = () => getJson<Profile>('/api/profile');

export default mount<RouteProps<typeof loader>>((renew, { loaderData }) => {
  let saved = loaderData;
  let form = { ...saved };
  let editing = false;

  const isChanged = () =>
    form.name !== saved.name || form.email !== saved.email;
  const blocker = useBlocker(isChanged);

  const setEditing = (value: boolean) => () => {
    editing = value;
    renew();
  };

  const onInput = (event: Event) => {
    const { name, value } = event.target as HTMLInputElement;
    form = { ...form, [name]: value };
    renew();
  };

  const save = async (event: Event) => {
    event.preventDefault();
    saved = await sendJson<Profile>('PUT', '/api/profile', form);
    showToast('Your account is saved.');
    renew();
  };

  return () => {
    const unsaved = editing && isChanged();

    return (
      <form
        class="account"
        onSubmit={save}
        onFocusin={setEditing(true)}
        onFocusout={setEditing(false)}
      >
        <h1>Account</h1>
        <label>
          Name
          <input name="name" value={form.name} onInput={onInput} />
        </label>
        <label>
          Email
          <input
            name="email"
            type="email"
            value={form.email}
            onInput={onInput}
          />
        </label>
        <p class="hint">{unsaved ? 'You have unsaved changes.' : ''}</p>
        <button type="submit" class="primary">
          Save
        </button>
        {unsaved && blocker.state === 'blocked' && (
          <ConfirmLeave onStay={blocker.reset} onLeave={blocker.proceed} />
        )}
      </form>
    );
  };
});
