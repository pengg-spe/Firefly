import fs from "node:fs";
import path from "node:path";
import { parseFile } from "music-metadata";

const MUSIC_DIR = path.resolve("public/assets/music");
const LRC_DIR = path.join(MUSIC_DIR, "lrc");
const COVER_DIR = path.join(MUSIC_DIR, "cover");
const OUT_FILE = path.resolve("src/data/music-list.ts");
const FALLBACK_COVER = "/assets/music/cover/109951169585655912.webp";
const AUDIO_EXT = /\.(mp3|flac|m4a|ogg|wav|aac|opus)$/i;

fs.mkdirSync(COVER_DIR, { recursive: true });
fs.mkdirSync(LRC_DIR, { recursive: true });
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

/** 毫秒 -> LRC 时间戳 [mm:ss.xx] */
function toLrcTime(ms) {
	const total = Math.max(0, Math.round(ms));
	const m = Math.floor(total / 60000);
	const s = Math.floor((total % 60000) / 1000);
	const cs = Math.floor((total % 1000) / 10);
	return `[${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}]`;
}

/**
 * 从 ID3 标签提取歌词文本。
 * music-metadata 不同版本结构不同，这里做兼容：
 *   v10+  -> common.lyrics: [{ syncText: [{ text, timestamp }] }]
 *   旧版  -> common.lyrics: string[]
 */
function extractLyrics(common) {
	const raw = common?.lyrics;
	if (!raw) return null;
	const first = Array.isArray(raw) ? raw[0] : raw;
	if (!first) return null;

	if (Array.isArray(first.syncText) && first.syncText.length) {
		return first.syncText
			.map((l) =>
				l.timestamp != null ? `${toLrcTime(l.timestamp)}${l.text ?? ""}` : (l.text ?? ""),
			)
			.join("\n");
	}
	if (typeof first === "string") return first;
	if (typeof first.text === "string") return first.text;
	return null;
}

const files = fs.readdirSync(MUSIC_DIR, { withFileTypes: true })
	.filter((e) => e.isFile() && AUDIO_EXT.test(e.name))
	.map((e) => e.name)
	.sort((a, b) => a.localeCompare(b, "zh-CN"));

const items = [];
let fromFile = 0;
let fromTag = 0;
let noLyrics = 0;

for (const file of files) {
	const full = path.join(MUSIC_DIR, file);
	const base = file.replace(/\.[^.]+$/, "");

	let title = base;
	let artist = "未知艺术家";
	let cover = FALLBACK_COVER;
	let embeddedLyrics = null;

	try {
		const { common } = await parseFile(full, { duration: false });

		if (common.title?.trim()) title = common.title.trim();
		if (common.artist?.trim()) artist = common.artist.trim();
		else if (common.artists?.length) artist = common.artists.join(" / ");

		// 内嵌封面 -> 导出为静态文件
		const pic = common.picture?.[0];
		if (pic) {
			const ext = pic.format.includes("png")
				? "png"
				: pic.format.includes("webp")
					? "webp"
					: "jpg";
			const coverName = `${base}.${ext}`;
			const coverPath = path.join(COVER_DIR, coverName);
			if (!fs.existsSync(coverPath)) {
				fs.writeFileSync(coverPath, Buffer.from(pic.data));
			}
			cover = `/assets/music/cover/${encodeURIComponent(coverName)}`;
		}

		embeddedLyrics = extractLyrics(common);
	} catch (err) {
		console.warn(`[music] 读取标签失败，回退文件名：${file} — ${err.message}`);
	}

	// 歌词优先级：同名 .lrc 文件 > ID3 内嵌歌词 > 无
	const lrcPath = path.join(LRC_DIR, `${base}.lrc`);
	let hasLrc = fs.existsSync(lrcPath);

	if (hasLrc) {
		fromFile++;
	} else if (embeddedLyrics?.trim()) {
		fs.writeFileSync(lrcPath, embeddedLyrics.trim() + "\n", "utf8");
		hasLrc = true;
		fromTag++;
	} else {
		noLyrics++;
	}

	items.push({
		name: title,
		artist,
		url: `/assets/music/${encodeURIComponent(file)}`,
		cover,
		...(hasLrc ? { lrc: `/assets/music/lrc/${encodeURIComponent(base)}.lrc` } : {}),
	});
}

const body = `// 此文件由 scripts/gen-music-list.mjs 自动生成，请勿手动编辑
export type MusicItem = {
	name: string;
	artist: string;
	url: string;
	cover: string;
	lrc?: string;
};

export const musicList: MusicItem[] = ${JSON.stringify(items, null, 2)};
`;

fs.writeFileSync(OUT_FILE, body);
console.log(
	`[music] 共 ${items.length} 首 | 歌词：文件 ${fromFile} 首、内嵌提取 ${fromTag} 首、无 ${noLyrics} 首`,
);
