// What is known, on disk. burns.jsonl gets one line per transaction and is only ever added to. state.json says how far
// the reading went, names.json holds the public names. The same burn can be offered many times and is kept once.
import fs from 'node:fs';
import path from 'node:path';
export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const at = n => path.join(dir, n),
    json = (n, d) => (fs.existsSync(at(n)) ? JSON.parse(fs.readFileSync(at(n), 'utf8')) : d),
    save = (n, v) => {
      fs.writeFileSync(at(n + '.tmp'), JSON.stringify(v, null, 1));
      fs.renameSync(at(n + '.tmp'), at(n));
    },
    burns = new Map(),
    seen = new Set();
  let version = 1;
  const keep = line => {
    seen.add(line.sig);
    let n = 0;
    for (const b of line.burns) {
      if (burns.has(b.id)) continue;
      burns.set(b.id, { ...b, amount: BigInt(b.amount) });
      n++;
    }
    if (n) version++;
    return n;
  };
  if (fs.existsSync(at('burns.jsonl'))) {
    const text = fs.readFileSync(at('burns.jsonl'), 'utf8');
    for (const l of text.split('\n')) {
      if (!l) continue;
      try {
        keep(JSON.parse(l));
      } catch {
        // a line that was cut off when the machine stopped: the transaction is read again
      }
    }
    if (text && !text.endsWith('\n')) fs.appendFileSync(at('burns.jsonl'), '\n');
  }
  return {
    burns,
    seen,
    state: json('state.json', {}),
    names: json('names.json', {}),
    get version() {
      return version;
    },
    touch: () => version++,
    /* true when this transaction was new */
    add(sig, slot, list) {
      if (seen.has(sig)) return false;
      const line = { sig, slot, burns: list.map(b => ({ ...b, amount: String(b.amount) })) };
      fs.appendFileSync(at('burns.jsonl'), JSON.stringify(line) + '\n');
      keep(line);
      return true;
    },
    saveState() {
      save('state.json', this.state);
    },
    saveNames() {
      version++;
      save('names.json', this.names);
    },
  };
}
