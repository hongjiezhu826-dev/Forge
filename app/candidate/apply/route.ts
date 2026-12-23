import {renderFirstApplicationPage} from '../../../lib/recruitmentIntake/firstApplicationPage';
import {intakePageResponse} from '../../../lib/recruitmentIntake/pageResponse';

export function GET() {
  return intakePageResponse(renderFirstApplicationPage);
}
