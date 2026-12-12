/**
 * 鉄道車両の「海側・山側」実車写真検索・CORS画像変換モジュール
 * ハルシネーションを防ぐため、合成側面図やAI描画図の自動生成は行わず、
 * Wikimedia Commons からの実車写真検索およびローカル/貼り付け画像の読込のみを提供する。
 */
import { imageElementToDataUrl } from './vehicle-ref-preview-state.js';

/** Wikimedia Commons API (origin=*) で鉄道車両写真を検索し、サムネイル一覧を返す */
export async function searchTrainPhotosWikimedia(query, limit = 12) {
  const q = String(query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} train OR rail OR 電車 OR 気動車 OR 客車 OR 機関車`,
    gsrlimit: String(Math.min(20, Math.max(4, limit))),
    prop: 'imageinfo',
    iiprop: 'url|mime|size',
    iiurlwidth: '640'
  });

  const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  if (!resp.ok) throw new Error(`Wikimedia検索に失敗しました (HTTP ${resp.status})`);
  const data = await resp.json();
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .map((p) => {
      const info = p?.imageinfo?.[0];
      if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) return null;
      return {
        title: String(p.title || '').replace(/^File:/i, ''),
        thumbUrl: info.thumburl || info.url,
        fullUrl: info.url,
        width: info.width || 0,
        height: info.height || 0
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

/** 外部CORS対応URLの画像をCanvas経由でプロジェクト保存可能なDataURLへ変換する */
export function fetchCorsImageAsDataUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        resolve(imageElementToDataUrl(img));
      } catch (err) {
        reject(new Error('外部画像のCORS変換に失敗しました: ' + (err.message || err)));
      }
    };
    img.onerror = () => reject(new Error('画像の読み込みに失敗しました（CORS非対応またはURL無効）。'));
    img.src = url;
  });
}
