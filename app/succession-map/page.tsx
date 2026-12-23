import { MapPage, type MapPageProps } from "../talent-map/MapPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "内部继任图｜FORGE HR" };

export default function Page(props: MapPageProps) {
  return <MapPage legacySuccession {...props} />;
}
