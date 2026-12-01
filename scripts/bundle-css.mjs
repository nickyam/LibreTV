#!/usr/bin/env node
/**
 * 把每个页面需要的那几张 CSS 拼成一张，减少首屏关键路径上的请求数。
 *
 * 为什么需要：tv.nickyam.com 每个页面原来引 2~3 张 CSS（styles + 页面级 + tailwind），
 * 也就是 2~3 个串行往返，FCP 卡在最后一张到达。合并成一张后只留 1 个往返。
 * 实测（本地 A/B）FCP 提前约 60~120ms，移动网络下差距更明显。
 *
 * 产物是构建物：源文件仍是 css/*.css，改样式请改源文件再跑 npm run css:bundle。
 * 拼接顺序沿用 HTML 原来的加载顺序，层叠结果与合并前完全一致。
 *
 * 用法：
 *   node scripts/bundle-css.mjs          生成 / 更新产物
 *   node scripts/bundle-css.mjs --check  只校验产物是否与源一致（CI 闸门），不一致退出 1
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// out 是产物路径，parts 按 HTML 原本的加载顺序排列（顺序不同会改变层叠结果，别乱动）
const BUNDLES = [
    {
        out: 'css/index.bundle.css',
        html: 'index.html',
        parts: ['css/styles.css', 'css/index.css', 'css/tailwind.css'],
    },
    {
        out: 'css/player.bundle.css',
        html: 'player.html',
        parts: ['css/styles.css', 'css/player.css', 'css/tailwind.css'],
    },
    {
        out: 'css/about.bundle.css',
        html: 'about.html',
        parts: ['css/styles.css', 'css/tailwind.css'],
    },
];

const checkOnly = process.argv.includes('--check');
const stale = [];

function build(entry) {
    const header = [
        '/*!',
        ` * 自动生成，请勿手改 —— 由 scripts/bundle-css.mjs 从下列文件拼出：`,
        ...entry.parts.map((p) => ` *   ${p}`),
        ' * 改样式请改上面的源文件，然后运行 npm run css:bundle',
        ' */',
        '',
    ].join('\n');

    const body = entry.parts
        .map((p) => {
            const css = readFileSync(join(ROOT, p), 'utf8');
            return `/* ===== ${p} ===== */\n${css.trimEnd()}\n`;
        })
        .join('\n');

    return `${header}${body}`;
}

for (const entry of BUNDLES) {
    const next = build(entry);
    const outAbs = join(ROOT, entry.out);
    const prev = existsSync(outAbs) ? readFileSync(outAbs, 'utf8') : null;

    if (prev === next) continue;

    stale.push(entry.out);
    if (!checkOnly) writeFileSync(outAbs, next);
}

if (checkOnly) {
    if (stale.length) {
        console.error(
            `以下 CSS 产物与源文件不一致，请运行 node scripts/bundle-css.mjs：\n  ${stale.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log('CSS 产物与源文件一致');
} else {
    console.log(
        stale.length
            ? `已更新 ${stale.length} 个 CSS 产物：${stale.map((p) => relative('', p)).join(', ')}`
            : 'CSS 产物已是最新，无需改动',
    );
}
