import { ToneSpinner } from "../vendor/tone/ui/spinner";

export default function Loading() {
  return <main className="route-loading" aria-label="页面正在加载" role="status">
    <h1><ToneSpinner role="presentation" aria-hidden="true" aria-live="off" />加载中</h1>
  </main>;
}
