import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function exercise({ win, version, root, profile, updates, later }) {
  if (version === '1.0.0') {
    profile.set('ab-setting', 'persist');
    profile.append({ session:'ab', kind:'message', text:'persist' });
    await updates.check();
    if (updates.state.status !== 'ready') throw new Error('A did not fetch B');
    await updates.check();
    await later();
    if (win.isDestroyed()) throw new Error('Deferred update closed the window');
    profile.set('ab-deferred',true);
  } else {
    await updates.check();
    writeFileSync(join(root,'ab.json'), JSON.stringify({
      version, setting:profile.get('ab-setting') === 'persist', deferred:profile.get('ab-deferred'),
      history:profile.list('ab')[0]?.text === 'persist',
    }));
  }
  win.close();
}
