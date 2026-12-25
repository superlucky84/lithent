import { describe, expect, it } from 'vitest';
import { h, lmount, mount, nextTick, render as mountDom } from 'lithent';
import { lstate, lstore, state, store } from 'lithent/helper';
import { pipe } from 'fp-pack';
import { component, render, withActions, withState, withStore } from '../index';

describe('@lithent/fp interop with mount, lmount, and stateless components', () => {
  it('interoperates seamlessly across mount, lmount, stateless, and component boundaries', async () => {
    const shared = store({ clicks: 0 });
    const lshared = lstore({ tag: 'v1' });

    // Stateless function component
    const Badge = ({ text }: { text: string }) => (
      <span class="badge">{text}</span>
    );

    // Classic mount child
    const MountChild = mount<{ label: string; onPing: () => void }>(renew => {
      const local = state(0, renew);
      const s = shared(renew);
      return props => (
        <div class="mount-child">
          <span class="mc-label">{props.label}</span>
          <span class="mc-shared">{s.clicks}</span>
          <span class="mc-local">{local.v}</span>
          <button
            class="mc-btn"
            onClick={() => {
              local.v += 1;
              s.clicks += 1;
              props.onPing();
            }}
          >
            mc
          </button>
        </div>
      );
    });

    // lmount child
    const LMountChild = lmount<{ prefix: string }>(() => {
      const local = lstate(10);
      const ls = lshared.useStore();
      return props => (
        <div class="lmount-child">
          <span class="lm-text">
            {props.prefix}:{ls.tag}:{local.v}
          </span>
          <button
            class="lm-btn"
            onClick={() => {
              local.v += 5;
              ls.tag = 'v2';
            }}
          >
            lm
          </button>
        </div>
      );
    });

    // @lithent/fp component hosting mount, lmount, and stateless children
    const PipelinePanel = component<{ title: string }>(init =>
      pipe(
        init,
        withState('pings', 0),
        withStore('shared', shared),
        withStore('lshared', lshared),
        withActions(c => ({
          onPing: () => {
            c.pings.v += 1;
          },
        })),
        render((c, props) => (
          <section class="fp-panel">
            <Badge
              text={`${props.title}:${c.pings.v}:${c.shared.clicks}:${c.lshared.tag}`}
            />
            <MountChild label={`p-${c.pings.v}`} onPing={c.actions.onPing} />
            <LMountChild prefix={props.title} />
          </section>
        ))
      )
    );

    // Classic mount root hosting @lithent/fp component
    const MountRoot = mount(renew => {
      const title = state('alpha', renew);
      return () => (
        <div>
          <button
            class="rename"
            onClick={() => {
              title.v = 'beta';
            }}
          >
            rename
          </button>
          <PipelinePanel title={title.v} />
        </div>
      );
    });

    const host = document.createElement('div');
    const destroy = mountDom(<MountRoot />, host);

    expect(host.querySelector('.badge')?.textContent).toBe('alpha:0:0:v1');
    expect(host.querySelector('.mc-label')?.textContent).toBe('p-0');
    expect(host.querySelector('.lm-text')?.textContent).toBe('alpha:v1:10');

    // MountChild mutates shared store & calls PipelinePanel action
    (host.querySelector('.mc-btn') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.badge')?.textContent).toBe('alpha:1:1:v1');
    expect(host.querySelector('.mc-label')?.textContent).toBe('p-1');
    expect(host.querySelector('.mc-shared')?.textContent).toBe('1');
    expect(host.querySelector('.mc-local')?.textContent).toBe('1');

    // LMountChild mutates lstore -> updates both LMountChild and PipelinePanel
    (host.querySelector('.lm-btn') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.badge')?.textContent).toBe('alpha:1:1:v2');
    expect(host.querySelector('.lm-text')?.textContent).toBe('alpha:v2:15');

    // MountRoot updates prop -> propagates through PipelinePanel to Badge & LMountChild
    (host.querySelector('.rename') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.badge')?.textContent).toBe('beta:1:1:v2');
    expect(host.querySelector('.lm-text')?.textContent).toBe('beta:v2:15');

    destroy();
  });

  it('mounts cleanly inside an lmount parent', async () => {
    const FpChild = component<{ count: number }>(init =>
      pipe(
        init,
        withState('bonus', 1),
        withActions(c => ({
          addBonus: () => {
            c.bonus.v += 1;
          },
        })),
        render((c, props) => (
          <div>
            <span class="sum">{props.count + c.bonus.v}</span>
            <button class="bonus" onClick={c.actions.addBonus}>
              +b
            </button>
          </div>
        ))
      )
    );

    const LMountParent = lmount(() => {
      const count = lstate(10);
      return () => (
        <div>
          <button
            class="parent-inc"
            onClick={() => {
              count.v += 10;
            }}
          >
            +10
          </button>
          <FpChild count={count.v} />
        </div>
      );
    });

    const host = document.createElement('div');
    const destroy = mountDom(<LMountParent />, host);

    expect(host.querySelector('.sum')?.textContent).toBe('11');

    (host.querySelector('.bonus') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.sum')?.textContent).toBe('12');

    (host.querySelector('.parent-inc') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.sum')?.textContent).toBe('22');

    destroy();
  });
});
