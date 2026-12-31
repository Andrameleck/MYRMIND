// Pure allowlist: an editor's forwarding hooks and a user's provider credentials
// must never enter a disposable test, including through the helper's parent env.
import { join } from 'node:path'
export function acceptanceEnvironment(source, root) {
  const allowed = /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|DISPLAY|XAUTHORITY|LANG|LC_ALL|LC_CTYPE|LD_LIBRARY_PATH)$/i
  const env = Object.fromEntries(Object.entries(source).filter(([key, value]) => allowed.test(key) && value !== undefined))
  return { ...env, HOME: join(root, 'home'), USERPROFILE: join(root, 'home'), APPDATA: join(root, 'home/appdata'), LOCALAPPDATA: join(root, 'home/localappdata'),
    TMPDIR: join(root, 'tmp'), TEMP: join(root, 'tmp'), TMP: join(root, 'tmp'), XDG_RUNTIME_DIR: join(root, 'runtime'),
    XDG_CONFIG_HOME: join(root, 'home/.config'), XDG_DATA_HOME: join(root, 'home/.local/share'),
    MYRMIND_HOME: join(root, 'data'), MYRMIND_CONFIG_HOME: join(root, 'config') }
}
