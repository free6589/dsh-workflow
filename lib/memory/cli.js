import { pathToFileURL } from 'node:url';
import { archiveDir, archiveFile, readArchive, recentArchiveDigest } from './archive.js';
import { captainBrief, readCaptainMemory, rememberCaptainProfile } from '../captain-memory.js';
const USAGE = [
    'usage: node lib/memory/cli.js <command> [options]',
    '',
    'commands:',
    '  recent                 print the newest archive entries (default)',
    '  path                   print the archive directory and file',
    '  captain                print the captain memory brief (three sheets)',
    '  profile                print the long-term user profile sheet',
    '  profile add <text>     remember one standing preference or rule',
    '  experience             print the experience sheet (one line per round)',
    '',
    'options:',
    '  --limit <n>            entries to print (default 20)',
    '  --dir <path>           archive directory (overrides DSH_WORKFLOW_MEMORY_DIR)',
    '  --kinds round,agent    restrict to entry kinds',
    '  --json                 print the entries as JSON',
].join('\n');
function parseArgs(argv) {
    let command = 'recent';
    let limit = 20;
    let dir;
    let kinds;
    let json = false;
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === 'recent')
            command = 'recent';
        else if (arg === 'path')
            command = 'path';
        else if (arg === '--json')
            json = true;
        else if (arg === '--limit') {
            const raw = argv[index + 1];
            index += 1;
            const parsed = raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
            if (Number.isFinite(parsed) && parsed > 0)
                limit = parsed;
        }
        else if (arg === '--dir') {
            const raw = argv[index + 1];
            index += 1;
            if (raw !== undefined && raw.trim() !== '')
                dir = raw;
        }
        else if (arg === '--kinds') {
            const raw = argv[index + 1];
            index += 1;
            if (raw !== undefined) {
                const wanted = raw.split(',').map(part => part.trim()).filter(part => part === 'round' || part === 'agent' || part === 'note');
                if (wanted.length > 0)
                    kinds = wanted;
            }
        }
    }
    return {
        command,
        limit,
        ...dir === undefined ? {} : { dir },
        ...kinds === undefined ? {} : { kinds },
        json,
    };
}
function addTextOf(rest) {
    const words = [];
    for (let index = 0; index < rest.length; index += 1) {
        const arg = rest[index];
        if (arg === '--dir' || arg === '--limit' || arg === '--kinds') {
            index += 1;
            continue;
        }
        if (arg.startsWith('--'))
            continue;
        words.push(arg);
    }
    return words.join(' ').trim();
}
export function runArchiveCli(argv, io = {
    out: line => process.stdout.write(`${line}\n`),
    err: line => process.stderr.write(`${line}\n`),
}) {
    if (argv.includes('--help') || argv.includes('-h')) {
        io.out(USAGE);
        return 0;
    }
    const parsed = parseArgs(argv);
    const dirOptions = parsed.dir === undefined ? {} : { dir: parsed.dir };
    if (argv[0] === 'captain') {
        const brief = captainBrief(readCaptainMemory(dirOptions));
        io.out(brief === '' ? `captain memory: empty (${archiveDir(dirOptions)})` : brief);
        return 0;
    }
    if (argv[0] === 'profile' && argv[1] === 'add') {
        const text = addTextOf(argv.slice(2));
        if (text === '') {
            io.err('usage: node lib/memory/cli.js profile add <text>');
            return 2;
        }
        const written = rememberCaptainProfile(text, dirOptions);
        io.out(written
            ? `remembered: ${text}`
            : 'not written: the text was empty, already remembered, or the memory directory is not writable');
        return 0;
    }
    if (argv[0] === 'profile') {
        const sheets = readCaptainMemory(dirOptions);
        io.out(sheets.profile === '' ? `profile: empty (${archiveDir(dirOptions)})` : sheets.profile);
        return 0;
    }
    if (argv[0] === 'experience') {
        const sheets = readCaptainMemory(dirOptions);
        io.out(sheets.experience === '' ? `experience: empty (${archiveDir(dirOptions)})` : sheets.experience);
        return 0;
    }
    if (parsed.command === 'path') {
        io.out(`dir:  ${archiveDir(dirOptions)}`);
        io.out(`file: ${archiveFile(dirOptions)}`);
        return 0;
    }
    if (parsed.json) {
        const entries = readArchive({
            ...dirOptions,
            limit: parsed.limit,
            ...parsed.kinds === undefined ? {} : { kinds: parsed.kinds },
        });
        io.out(JSON.stringify(entries, null, 2));
        return 0;
    }
    io.out(recentArchiveDigest({
        ...dirOptions,
        limit: parsed.limit,
        ...parsed.kinds === undefined ? {} : { kinds: parsed.kinds },
    }));
    return 0;
}
function isEntryPoint() {
    const entry = process.argv[1];
    if (entry === undefined)
        return false;
    try {
        return import.meta.url === pathToFileURL(entry).href;
    }
    catch {
        return false;
    }
}
if (isEntryPoint()) {
    process.exitCode = runArchiveCli(process.argv.slice(2));
}
//# sourceMappingURL=cli.js.map