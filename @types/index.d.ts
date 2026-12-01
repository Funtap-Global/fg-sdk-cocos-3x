// @types/index.d.ts — khai báo type tối thiểu cho FGSDK extension.
//
// CHỦ Ý self-contained: KHÔNG import '@cocos/creator-types' (package nặng, chỉ cần lúc dev
// autocomplete). Cocos editor cấp API thật lúc chạy; dist/*.js không cần type. Ở đây chỉ khai
// đủ shape mà source/*.ts dùng để `tsc` biên dịch sạch. Muốn autocomplete đầy đủ thì
// `npm i -D @cocos/creator-types` rồi đổi các `any` bên dưới sang type thật.

// ── Editor global (Cocos Creator editor) ──────────────────────────────────────
declare global {
  const Editor: {
    Project: { path: string };
    Message: { request(pkg: string, method: string, ...args: any[]): Promise<any> };
    // Panel API (Cocos 3.8) — define() nhận panel definition, open() mở panel theo "<pkg>.<name>".
    Panel: {
      define(options: any): any;
      open(name: string): void;
      close(name: string): void;
    };
    // Profile (per-user config, ~ EditorPrefs Unity) — lưu API key.
    Profile: {
      getConfig(pkg: string, key: string, type?: string): Promise<any>;
      setConfig(pkg: string, key: string, value: any, type?: string): Promise<void>;
    };
    UI: any;
  };
}

// ── Build task option / result (mảnh dùng trong hooks) ────────────────────────
export interface IBuildTaskOption {
  platform: string;
  buildPath: string;
  outputName: string;
  packages: { [pkg: string]: any };
}

export interface ITaskOptions extends IBuildTaskOption {}

export interface IBuildResult {
  settings?: any;
  containsAsset?(uuid: string): boolean;
  getAssetPathInfo?(uuid: string): any;
  [key: string]: any;
}

// ── Build hook signatures (khớp export trong hooks.ts) ────────────────────────
export namespace BuildHook {
  type throwError = boolean;
  type load = () => Promise<void> | void;
  type unload = () => Promise<void> | void;
  type onBeforeBuild = (options: ITaskOptions, result?: IBuildResult) => Promise<void> | void;
  type onAfterBuild = (options: ITaskOptions, result: IBuildResult) => Promise<void> | void;
  type onError = (options?: ITaskOptions, result?: IBuildResult) => Promise<void> | void;
}

// ── Build plugin (builder.ts) ─────────────────────────────────────────────────
export namespace BuildPlugin {
  type load = () => void;
  interface OptionRender {
    ui: string;
    attributes?: { [k: string]: any };
  }
  interface OptionItem {
    label: string;
    description?: string;
    default?: any;
    render: OptionRender;
  }
  interface ConfigEntry {
    hooks?: string;
    panel?: string;
    doc?: string;
    options?: { [key: string]: OptionItem };
  }
  interface Configs {
    [pattern: string]: ConfigEntry;
  }
  type AssetHandlers = string;
}

// ── Ambient module cho lib chưa cài @types (build không cần cài type riêng) ────
declare module "plist" {
  export function parse(xml: string): any;
  export function build(obj: any): string;
}
declare module "xcode" {
  export function project(path: string): any;
}
declare module "uuid" {
  export function v4(): string;
}
