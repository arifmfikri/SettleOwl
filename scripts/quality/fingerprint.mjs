import {createHash} from 'node:crypto';
import {readdirSync,readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';

export function fingerprint(root=process.cwd()) {
    const paths=['package.json','package-lock.json','tsconfig.json','vitest.config.ts','.github/workflows/quality.yml','sonar-project.properties','quality.config.json','.env.example','.gitignore'];

    const ignored = new Set(['node_modules','dist','coverage','logs','credentials','private','secrets']);
    for (const dir of ['.github', '.github/workflows']) {
        if (!lstatSync(join(root, dir)).isDirectory()) throw new Error('Invalid workflow directory');
    }

    function walk(dir) {
        if (!lstatSync(join(root, dir)).isDirectory()) throw new Error('Invalid input directory');
        for(const name of readdirSync(join(root,dir))) {
            if (name.startsWith('.') || ignored.has(name) || /(?:credentials)|(?:secrets?\.json$)/i.test(name)) continue;
            const rel=dir+'/'+name;
            const st=lstatSync(join(root,rel));
            if (st.isSymbolicLink()) throw new Error('Unexpected symlink');
            if(st.isDirectory()) walk(rel);
            else if (/\.(ts|js|mjs|cjs|mts|cts|json|csv|jsonl|tsx|jsx|ya?ml|properties)$/i.test(name)) {
                paths.push(rel);
            }
        }
    }

    ['src','fixtures','tests','scripts'].forEach(walk);

    const hash=createHash('sha256');
    for(const rel of paths.toSorted((a, b) => a.localeCompare(b, 'en'))) {
        const fpath=join(root,rel);
        if (!lstatSync(fpath).isFile()) throw new Error('Invalid fingerprint input');
        const bytes=readFileSync(fpath);
        hash.update(rel+'\0'+bytes.length+'\0');
        hash.update(bytes);
    }

    return hash.digest('hex');
}
