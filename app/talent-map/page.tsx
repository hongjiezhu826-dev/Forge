import { MapPage, type MapPageProps } from "./MapPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "人才地图｜FORGE HR" };

export default function Page(props: MapPageProps) {
  return <MapPage {...props} />;
}
