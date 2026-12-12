// ブラウザ連動 MCP ツール定義と実行ディスパッチモジュール
export const MCP_TOOLS = [
  {
    name: 'get_editor_status',
    description: '現在ブラウザで開いている Simutrans エディタの状態（ベース画像・マスク・レイヤー・形式情報・dat/ja.tab状態）を取得します。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_canvas_image',
    description: 'ブラウザ上の現在のベース画像・マスク画像・または合成結果PNGを画像として取得します。',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: ['composite', 'base', 'mask'],
          description: '取得対象: composite(合成結果), base(ベース画像), mask(マスク画像)'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'get_vehicle_layout_info',
    description: '現在開いている車両画像の圧縮/標準レイアウト、各方向(S,E,SE,SW,N,W,NW,NE)の座標、およびベース画像の明るさ基準で検出した正面(F)/側面(S)/屋根(R)部位マップと各列底面Yを取得します。',
    inputSchema: {
      type: 'object',
      properties: {
        overrideLen: { type: 'string', description: '車体長上書き ("auto" または "4"〜"10")' },
        includeRegionMap: { type: 'boolean', description: '明るさ基準の部位マップ・底面Y情報を含めるか（既定: true）' },
        rowIndex: { type: 'number', description: '取得対象の行番号（省略時は全行）' },
        includeAsciiMap: { type: 'boolean', description: '各方向のF/S/Rアスキーマップを含めるか（既定: true）' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'create_new_base_image',
    description: '指定した幅・高さの #E7FFFF 背景ベース画像を新規作成します。',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'integer', minimum: 1, maximum: 2048 },
        height: { type: 'integer', minimum: 1, maximum: 2048 },
        name: { type: 'string' }
      },
      required: ['width', 'height'],
      additionalProperties: false
    }
  },
  {
    name: 'load_vehicle_template_series',
    description: '鉄道車両の形式名と描くべき形式候補から車両ベース画像を生成してエディタへ適用し、形式情報を dat / ja.tab / 採色へ引き継ぎます。',
    inputSchema: {
      type: 'object',
      properties: {
        seriesName: { type: 'string', description: '鉄道車両の形式・系列名 (例: 国鉄 103系 中央線)' },
        seriesIdAscii: { type: 'string', description: '半角英数識別プレフィックス (例: JNR_103)' },
        layoutMode: { type: 'string', enum: ['compressed', 'standard'] },
        liverySummary: { type: 'string' },
        forms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              formName: { type: 'string' },
              enId: { type: 'string' },
              jaName: { type: 'string' },
              role: { type: 'string', enum: ['head', 'middle_motor', 'middle_trailer', 'loco', 'special'] },
              headPlacement: { type: 'string', enum: ['none', 'front_only', 'rear_only', 'both', 'double_cab'] },
              otrpReverse: { type: 'boolean' },
              length: { type: 'integer', minimum: 1, maximum: 32 },
              templateFile: { type: 'string' },
              templateRowIndex: { type: 'integer', minimum: 0 },
              notes: { type: 'string' },
              isMotor: { type: 'boolean' },
              powerKw: { type: 'number' },
              weightT: { type: 'number' },
              payload: { type: 'integer' },
              speed: { type: 'integer' },
              introYear: { type: 'integer' }
            },
            required: ['formName']
          }
        }
      },
      required: ['seriesName', 'forms'],
      additionalProperties: false
    }
  },
  {
    name: 'edit_base_pixels',
    description: '現在のベース画像またはマスク画像へピクセル配列を描画します。2面/4方向同時編集や窓色変換・壁色差分オプションも指定可能です。',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['base', 'mask'] },
        mirrorMode: { type: 'string', enum: ['off', '2way', 'S-E-N-W', 'S-E', 'N-W', 'SW-NE', 'SE-NW'] },
        sameColor: { type: 'boolean', description: '位置取り/マスク用：影差分や窓色変換を行わず描画中の同色で同時編集する' },
        shadowMode: { type: 'string', enum: ['wall_diff', 'direct'] },
        shadowStrengthPct: { type: 'number', minimum: 0, maximum: 250 },
        windowMode: { type: 'string', enum: ['swap', 'region_force', 'none'] },
        pixels: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              x: { type: 'integer', minimum: 0 },
              y: { type: 'integer', minimum: 0 },
              color: { type: 'string', description: '#RRGGBB または #RRGGBBAA' }
            },
            required: ['x', 'y', 'color']
          }
        }
      },
      required: ['pixels'],
      additionalProperties: false
    }
  },
  {
    name: 'set_paint_palette',
    description: 'ペイントエディタのベースまたはマスクパレットへ色（および部位ラベル）を追加または置換します。',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['mask', 'base'] },
        mode: { type: 'string', enum: ['append', 'replace'] },
        colors: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              hex: { type: 'string' },
              role: { type: 'string' }
            },
            required: ['hex']
          }
        }
      },
      required: ['colors'],
      additionalProperties: false
    }
  },
  {
    name: 'set_mask_tint_and_tone',
    description: 'マスク色ごとの乗算カラー (Tint) や全体トーン設定を更新し、メインキャンバスを再描画します。',
    inputSchema: {
      type: 'object',
      properties: {
        enableMaskTint: { type: 'boolean' },
        tintMap: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: '例: { "#FF0000": "#F15A22" }'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'get_dat_and_jatab',
    description: '現在のエディタの .dat テキストと ja.tab テキストを取得します。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'update_dat_state',
    description: 'ブラウザ上の dat 生成器にオブジェクト配列（JSON）または直接の dat テキストを反映し、ja.tab も再生成します。',
    inputSchema: {
      type: 'object',
      properties: {
        objects: { type: 'array', items: { type: 'object' } },
        rawDatText: { type: 'string' },
        datFilename: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'compile_pak',
    description: 'ブラウザ上の makeobj WASM を実行して .pak コンパイルを行い、終了コード・ログ・出力サイズを返します。',
    inputSchema: {
      type: 'object',
      properties: {
        pakArg: { type: 'string', description: 'pak, pak64, pak96, pak128 等' },
        pakFilename: { type: 'string' },
        datFilename: { type: 'string' },
        downloadInBrowser: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'draw_vehicle_features',
    description: 'ベース画像の明るさ基準部位(正面/側面/屋根)と側面底面位置を元に、窓(底面から4px・5px目)・扉(底面から1〜5px目)・帯/塗分けを8方向(または指定方向)へ一括描画します。ベース編集時は面向き窓色(#57656F/#4D4D4D)と壁差分陰影を自動適用し、マスク編集時は同色塗分けを行います。',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['base', 'mask'], description: '描画対象 ("base" または "mask")' },
        rowIndex: { type: 'number', description: '描画対象の車両行インデックス（0始まり、既定: 0）' },
        rowIndices: { type: 'array', items: { type: 'number' }, description: '複数行を同時指定する場合の行インデックス配列' },
        directions: {
          type: 'array',
          items: { type: 'string', enum: ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE'] },
          description: '描画対象方向（省略時は全8方向）'
        },
        overrideLen: { type: 'string', description: '車体長上書き ("auto" または "4"〜"10")' },
        sameColor: { type: 'boolean', description: '影変換せず指定色でそのまま塗るか（mask時は既定true）' },
        shadowMode: { type: 'string', enum: ['wall_diff', 'direct'] },
        shadowStrengthPct: { type: 'number' },
        windowMode: { type: 'string', enum: ['region_force', 'swap', 'none'] },
        referenceDir: { type: 'string', enum: ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE'] },
        windows: {
          type: 'array',
          description: '側面窓仕様配列（高さ既定: 底面から4,5px目）',
          items: {
            type: 'object',
            properties: {
              sideCols: { type: 'array', items: { type: 'number' } },
              sideRatios: { type: 'array', items: { type: 'number' } },
              sideColRange: { type: 'array', items: { type: 'number' } },
              sideRangeRatio: { type: 'array', items: { type: 'number' } },
              step: { type: 'number' },
              colSpan: { type: 'number' },
              allSideCols: { type: 'boolean' },
              heightsFromBottom: { type: 'array', items: { type: 'number' }, description: '既定: [4, 5]' },
              color: { type: 'string', description: '窓色 #HEX（既定: #4D4D4D、base時は面別に#57656F/#4D4D4D自動変換）' }
            }
          }
        },
        doors: {
          type: 'array',
          description: '側面扉仕様配列（高さ既定: 底面から1〜5px目）',
          items: {
            type: 'object',
            properties: {
              sideCols: { type: 'array', items: { type: 'number' } },
              sideRatios: { type: 'array', items: { type: 'number' } },
              sideColRange: { type: 'array', items: { type: 'number' } },
              sideRangeRatio: { type: 'array', items: { type: 'number' } },
              step: { type: 'number' },
              colSpan: { type: 'number' },
              heightsFromBottom: { type: 'array', items: { type: 'number' }, description: '既定: [1, 2, 3, 4, 5]' },
              color: { type: 'string', description: '扉色 #HEX（既定: #595959）' },
              topWindowColor: { type: 'string', description: '扉上部に窓を入れる場合の窓色 #HEX（4〜5px目等）' },
              topWindowHeights: { type: 'array', items: { type: 'number' }, description: '既定: [4, 5]' }
            }
          }
        },
        frontWindows: {
          type: 'array',
          description: '正面窓仕様配列（高さ既定: 底面から4,5px目）',
          items: {
            type: 'object',
            properties: {
              cols: { type: 'array', items: { type: 'number' } },
              colRatios: { type: 'array', items: { type: 'number' } },
              heightsFromBottom: { type: 'array', items: { type: 'number' } },
              color: { type: 'string' }
            }
          }
        },
        regionFills: {
          type: 'array',
          description: '正面/側面/屋根領域の塗分け・帯描画仕様配列',
          items: {
            type: 'object',
            properties: {
              region: { type: 'string', enum: ['front', 'side', 'roof'] },
              color: { type: 'string' },
              sideCols: { type: 'array', items: { type: 'number' } },
              sideRatios: { type: 'array', items: { type: 'number' } },
              sideColRange: { type: 'array', items: { type: 'number' } },
              sideRangeRatio: { type: 'array', items: { type: 'number' } },
              step: { type: 'number' },
              colSpan: { type: 'number' },
              heightsFromBottom: { type: 'array', items: { type: 'number' } }
            },
            required: ['region', 'color']
          }
        }
      },
      additionalProperties: false
    }
  }
];

export async function executeMcpTool(bridge, name, args = {}) {
  if (name === 'get_canvas_image') {
    const res = await bridge.callBrowser('get_canvas_image', args, 30000);
    const content = [];
    if (res?.base64Png) {
      content.push({ type: 'image', data: res.base64Png, mimeType: 'image/png' });
    }
    const { base64Png, ...meta } = res || {};
    content.push({ type: 'text', text: JSON.stringify(meta, null, 2) });
    return { content };
  }

  const res = await bridge.callBrowser(name, args, 35000);
  return {
    content: [{ type: 'text', text: JSON.stringify(res, null, 2) }]
  };
}
