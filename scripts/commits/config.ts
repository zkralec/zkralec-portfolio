// What counts as a line I've shipped. build.ts reads this; dataset.ts applies it; the summary
// reports what every exclusion rule removed, so a rule that's too broad shows up there.

export interface ExclusionRule {
  /** Short name for the summary. */
  name: string;
  /** Tested against the file's path from the repo root, after a rename. */
  test: RegExp;
}

export interface Language {
  name: string;
  /** Lowercase, with the dot. */
  extensions: string[];
  /** Exact basenames, for files without a telling extension. */
  filenames?: string[];
  /** Takes extensionless dotfiles such as .gitignore and .prettierrc. */
  dotfiles?: boolean;
}

export interface Config {
  /** My commit emails. A commit counts when its author email is one of these. */
  emails: string[];
  /**
   * My author names, "zkralec" and "Zachary Kralec". Identity is the email, so both names
   * merge on their own; a name here with an email that isn't flags a commit to look at.
   */
  names: string[];
  /** Coding agents that commit for me. Counted only in repos owned by ownAccounts. */
  agentEmails: string[];
  ownAccounts: string[];
  /**
   * Private repos with a case study on the site, by repo name without the owner, lower case.
   * The dataset labels each with that name so the site can count its commits; its commits keep
   * salted ids and no messages, and every other private repo stays anonymous. Naming one here
   * makes it public, so add a repo only once its case study ships.
   */
  labeledPrivate: string[];
  /** In order: a file is attributed to the first rule that matches it. */
  exclusions: ExclusionRule[];
  /** Keyed by the short id the dataset stores. Unmatched files are "other". */
  languages: Record<string, Language>;
}

const dir = (names: string) => new RegExp(`(^|/)(${names})/`, 'i');

export const config: Config = {
  emails: ['zkralec@icloud.com', '157630586+zkralec@users.noreply.github.com'],
  names: ['zkralec', 'Zachary Kralec'],
  agentEmails: ['noreply@anthropic.com'],
  ownAccounts: ['zkralec'],
  labeledPrivate: ['artata'],

  exclusions: [
    // This dataset, if it's ever committed under my name.
    { name: 'this dataset', test: /^src\/data\/commits\./ },
    {
      name: 'vendored',
      test: new RegExp(
        [
          dir(
            'node_modules|bower_components|site-packages|vendor|vendored|third_party|Pods|Carthage',
          ).source,
          // A virtualenv's own parts only: the early scrapers keep their code in venv/ itself.
          '(^|/)(venv|\\.venv|env)/(bin|scripts|lib|lib64|include|share|etc)/',
          '(^|/)(venv|\\.venv|env)/pyvenv\\.cfg$',
        ].join('|'),
        'i',
      ),
    },
    // Installed agent skills and settings, mostly third-party.
    {
      name: 'agent tooling',
      test: dir('\\.claude|\\.agents|\\.continue|\\.cursor'),
    },
    { name: 'artifacts/', test: dir('artifacts') },
    {
      name: 'build output',
      test: new RegExp(
        [
          dir(
            'dist|build|\\.next|\\.astro|\\.svelte-kit|\\.vercel|coverage|__pycache__|\\.pytest_cache|DerivedData',
          ).source,
          '\\.min\\.(js|css)$',
          '\\.map$',
          '\\.pyc$',
        ].join('|'),
        'i',
      ),
    },
    {
      name: 'lockfiles',
      test: /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|Pipfile\.lock|uv\.lock|Cargo\.lock|Gemfile\.lock|composer\.lock|Package\.resolved|go\.sum)$/,
    },
    {
      name: 'Xcode-generated',
      test: /\.(pbxproj|xcscheme|xcworkspacedata|xcbkptlist|xcsettings)$|(^|\/)xcuserdata\//,
    },
    {
      name: 'images, media, fonts, binaries',
      test: /\.(png|jpe?g|gif|webp|avif|svg|ico|icns|bmp|tiff?|heic|psd|ai|sketch|fig|mp4|webm|mov|m4v|avi|mp3|wav|ogg|m4a|aac|flac|woff2?|ttf|otf|eot|afm|pdf|glb|gltf|fbx|obj|stl|usdz?|blend|ply|ktx2|hdr|exr|zip|gz|tgz|tar|7z|rar|dmg|exe|dll|so|dylib|wasm|bin|pkl|pt|onnx|h5|npy|npz|parquet|sqlite3?|db)$/i,
    },
    {
      name: 'data files and fixtures',
      test: new RegExp(
        [
          dir('fixtures|__fixtures__|__snapshots__').source,
          '\\.(csv|tsv|jsonl|ndjson|log|snap)$',
        ].join('|'),
        'i',
      ),
    },
    // Every .json except configuration written by hand.
    {
      name: 'JSON (not config)',
      test: /(^|\/)(?!(package|tsconfig(\.[\w-]+)?|jsconfig|vercel|manifest|deno|biome|turbo|\.eslintrc|\.prettierrc|\.babelrc|launch|settings|extensions)\.json$)[^/]+\.json$/i,
    },
  ],

  languages: {
    ts: { name: 'TypeScript', extensions: ['.ts', '.tsx', '.mts', '.cts'] },
    js: { name: 'JavaScript', extensions: ['.js', '.jsx', '.mjs', '.cjs'] },
    py: { name: 'Python', extensions: ['.py', '.pyi', '.pyx', '.pxd'] },
    swift: { name: 'Swift', extensions: ['.swift'] },
    luau: { name: 'Luau', extensions: ['.luau', '.lua'] },
    astro: { name: 'Astro', extensions: ['.astro'] },
    html: {
      name: 'HTML',
      extensions: ['.html', '.htm', '.jinja', '.j2', '.mako', '.hbs', '.ejs'],
    },
    css: { name: 'CSS', extensions: ['.css', '.scss', '.sass', '.less'] },
    md: {
      name: 'Markdown',
      extensions: ['.md', '.mdx', '.markdown', '.rst', '.txt'],
    },
    sh: {
      name: 'Shell',
      extensions: ['.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat'],
    },
    sql: { name: 'SQL', extensions: ['.sql'] },
    glsl: { name: 'Shaders', extensions: ['.glsl', '.vert', '.frag', '.wgsl'] },
    c: {
      name: 'C',
      extensions: ['.c', '.h', '.cc', '.cpp', '.hpp', '.m', '.mm'],
    },
    config: {
      name: 'Config',
      dotfiles: true,
      extensions: [
        '.json',
        '.yaml',
        '.yml',
        '.toml',
        '.ini',
        '.cfg',
        '.conf',
        '.xml',
        '.plist',
        '.entitlements',
        '.storekit',
        '.example',
      ],
      filenames: ['Dockerfile', 'Makefile', 'Procfile', 'CODEOWNERS'],
    },
  },
};
