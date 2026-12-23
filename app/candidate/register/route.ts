import {renderIntakePage} from "../../../lib/recruitmentIntake/page";
import {intakePageResponse} from "../../../lib/recruitmentIntake/pageResponse";

export function GET() {
  return intakePageResponse(renderIntakePage);
}
