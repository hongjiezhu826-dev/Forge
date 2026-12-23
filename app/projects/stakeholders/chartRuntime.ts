import {init,use as register} from 'echarts/core';
import {ScatterChart,LinesChart} from 'echarts/charts';
import {GridComponent,TooltipComponent,GraphicComponent,MarkLineComponent} from 'echarts/components';
import {SVGRenderer} from 'echarts/renderers';
register([ScatterChart,LinesChart,GridComponent,TooltipComponent,GraphicComponent,MarkLineComponent,SVGRenderer]);
export {init};
