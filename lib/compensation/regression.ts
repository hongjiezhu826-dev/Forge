import { compensationDomainError } from "./validation";

export type OlsCoefficient = {
  confidence95: [number, number];
  estimate: number;
  name: string;
  pValue: number;
  standardError: number;
  t: number;
};

export type OlsResult = {
  adjustedRSquared: number;
  coefficients: OlsCoefficient[];
  conditionNumber: number;
  degreesOfFreedom: number;
  limitations: string[];
  n: number;
  rSquared: number;
  rank: number;
};

export type OlsOptions = {
  categoryGroupCounts?: Readonly<Record<string, number>>;
};

export type CategoricalEncoding = {
  baseline: string;
  columnNames: string[];
  groupCounts: Record<string, number>;
  levels: string[];
  matrix: number[][];
};

export function encodeCategorical(
  values: readonly string[],
  variableName: string,
  baseline: string,
): CategoricalEncoding {
  const name = variableName.trim();
  const normalizedBaseline = baseline.trim();
  const normalizedValues = values.map((value) => value.trim());
  if (!name || !normalizedBaseline || normalizedValues.some((value) => !value)) {
    throw compensationDomainError("COMPENSATION_CATEGORY_INVALID");
  }
  const groupCounts = Object.fromEntries(
    [...new Set(normalizedValues)].map((level) => [
      level,
      normalizedValues.filter((value) => value === level).length,
    ]),
  );
  if (!(normalizedBaseline in groupCounts)) {
    throw compensationDomainError("COMPENSATION_CATEGORY_BASELINE_INVALID");
  }
  const levels = Object.keys(groupCounts)
    .filter((level) => level !== normalizedBaseline)
    .sort((left, right) => left.localeCompare(right, "zh-CN"));
  return {
    baseline: normalizedBaseline,
    levels,
    columnNames: levels.map((level) => `${name}=${level}`),
    matrix: normalizedValues.map((value) => levels.map((level) => Number(value === level))),
    groupCounts,
  };
}

type QrResult = {
  permutation: number[];
  qtY: number[];
  r: number[][];
  rank: number;
};

function columnPivotedHouseholderQr(
  matrix: readonly (readonly number[])[],
  y: readonly number[],
): QrResult {
  const n = matrix.length;
  const p = matrix[0].length;
  const r = matrix.map((row) => [...row]);
  const qtY = [...y];
  const permutation = Array.from({ length: p }, (_, index) => index);

  for (let column = 0; column < p; column += 1) {
    let pivot = column;
    let pivotNorm = -1;
    for (let candidate = column; candidate < p; candidate += 1) {
      let normSquared = 0;
      for (let row = column; row < n; row += 1) {
        normSquared += r[row][candidate] ** 2;
      }
      if (normSquared > pivotNorm) {
        pivot = candidate;
        pivotNorm = normSquared;
      }
    }
    if (pivot !== column) {
      for (let row = 0; row < n; row += 1) {
        [r[row][column], r[row][pivot]] = [r[row][pivot], r[row][column]];
      }
      [permutation[column], permutation[pivot]] = [permutation[pivot], permutation[column]];
    }

    const norm = Math.hypot(...r.slice(column).map((row) => row[column]));
    if (norm === 0) {
      r[column][column] = 0;
      continue;
    }
    const alpha = r[column][column] >= 0 ? -norm : norm;
    const vector = r.slice(column).map((row) => row[column]);
    vector[0] -= alpha;
    const vectorNormSquared = vector.reduce((total, value) => total + value ** 2, 0);
    if (vectorNormSquared === 0) continue;

    for (let target = column; target < p; target += 1) {
      let dot = 0;
      for (let index = 0; index < vector.length; index += 1) {
        dot += vector[index] * r[column + index][target];
      }
      const factor = (2 * dot) / vectorNormSquared;
      for (let index = 0; index < vector.length; index += 1) {
        r[column + index][target] -= factor * vector[index];
      }
    }
    let yDot = 0;
    for (let index = 0; index < vector.length; index += 1) {
      yDot += vector[index] * qtY[column + index];
    }
    const yFactor = (2 * yDot) / vectorNormSquared;
    for (let index = 0; index < vector.length; index += 1) {
      qtY[column + index] -= yFactor * vector[index];
    }
    r[column][column] = alpha;
    for (let row = column + 1; row < n; row += 1) r[row][column] = 0;
  }

  const diagonal = Array.from({ length: p }, (_, index) => Math.abs(r[index][index]));
  const maxDiagonal = Math.max(...diagonal);
  const epsilon = Number.EPSILON * Math.max(n, p) * maxDiagonal;
  const rank = diagonal.filter((value) => value > epsilon).length;
  return { permutation, qtY, r, rank };
}

function solveUpperTriangular(r: readonly (readonly number[])[], values: readonly number[]) {
  const p = values.length;
  const solution = Array.from({ length: p }, () => 0);
  for (let row = p - 1; row >= 0; row -= 1) {
    let remaining = values[row];
    for (let column = row + 1; column < p; column += 1) {
      remaining -= r[row][column] * solution[column];
    }
    solution[row] = remaining / r[row][row];
  }
  return solution;
}

function inverseUpperTriangular(r: readonly (readonly number[])[], p: number) {
  const inverse = Array.from({ length: p }, () => Array.from({ length: p }, () => 0));
  for (let column = 0; column < p; column += 1) {
    const unit = Array.from({ length: p }, (_, index) => Number(index === column));
    const solution = solveUpperTriangular(r, unit);
    for (let row = 0; row < p; row += 1) inverse[row][column] = solution[row];
  }
  return inverse;
}

function symmetricEigenvalues(matrix: number[][]) {
  const size = matrix.length;
  const values = matrix.map((row) => [...row]);
  const maxIterations = Math.max(1, 100 * size * size);
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let pivotRow = 0;
    let pivotColumn = 0;
    let largest = 0;
    for (let row = 0; row < size; row += 1) {
      for (let column = row + 1; column < size; column += 1) {
        const candidate = Math.abs(values[row][column]);
        if (candidate > largest) {
          largest = candidate;
          pivotRow = row;
          pivotColumn = column;
        }
      }
    }
    const diagonalScale = Math.max(1, ...values.map((row, index) => Math.abs(row[index])));
    if (largest <= Number.EPSILON * diagonalScale * size) break;

    const app = values[pivotRow][pivotRow];
    const aqq = values[pivotColumn][pivotColumn];
    const apq = values[pivotRow][pivotColumn];
    const angle = 0.5 * Math.atan2(2 * apq, aqq - app);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);

    for (let index = 0; index < size; index += 1) {
      if (index === pivotRow || index === pivotColumn) continue;
      const aip = values[index][pivotRow];
      const aiq = values[index][pivotColumn];
      values[index][pivotRow] = cosine * aip - sine * aiq;
      values[pivotRow][index] = values[index][pivotRow];
      values[index][pivotColumn] = sine * aip + cosine * aiq;
      values[pivotColumn][index] = values[index][pivotColumn];
    }
    values[pivotRow][pivotRow] = cosine ** 2 * app - 2 * sine * cosine * apq + sine ** 2 * aqq;
    values[pivotColumn][pivotColumn] = sine ** 2 * app + 2 * sine * cosine * apq + cosine ** 2 * aqq;
    values[pivotRow][pivotColumn] = 0;
    values[pivotColumn][pivotRow] = 0;
  }
  return values.map((row, index) => row[index]);
}

function matrixConditionNumber(matrix: readonly (readonly number[])[]) {
  const maximum = Math.max(...matrix.flatMap((row) => row.map(Math.abs)));
  if (!Number.isFinite(maximum) || maximum === 0) return Number.MAX_VALUE;
  const p = matrix[0].length;
  const gram = Array.from({ length: p }, () => Array.from({ length: p }, () => 0));
  for (const row of matrix) {
    for (let left = 0; left < p; left += 1) {
      for (let right = left; right < p; right += 1) {
        gram[left][right] += (row[left] / maximum) * (row[right] / maximum);
        gram[right][left] = gram[left][right];
      }
    }
  }
  const eigenvalues = symmetricEigenvalues(gram)
    .map((value) => Math.max(0, value))
    .sort((left, right) => left - right);
  const largest = eigenvalues[eigenvalues.length - 1];
  const smallest = eigenvalues[0];
  if (!(largest > 0) || !(smallest > 0)) return Number.MAX_VALUE;
  const condition = Math.sqrt(largest / smallest);
  return Number.isFinite(condition) ? condition : Number.MAX_VALUE;
}

const LANCZOS_COEFFICIENTS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
] as const;

function logGamma(value: number): number {
  if (value < 0.5) {
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  }
  const shifted = value - 1;
  let series = LANCZOS_COEFFICIENTS[0];
  for (let index = 1; index < LANCZOS_COEFFICIENTS.length; index += 1) {
    series += LANCZOS_COEFFICIENTS[index] / (shifted + index);
  }
  const t = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(series);
}

function betaContinuedFraction(a: number, b: number, x: number) {
  const maxIterations = 200;
  const tolerance = 3e-12;
  const floor = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < floor) d = floor;
  d = 1 / d;
  let result = d;
  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const twice = 2 * iteration;
    let aa = (iteration * (b - iteration) * x) / ((qam + twice) * (a + twice));
    d = 1 + aa * d;
    if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c;
    if (Math.abs(c) < floor) c = floor;
    d = 1 / d;
    result *= d * c;
    aa = -((a + iteration) * (qab + iteration) * x) / ((a + twice) * (qap + twice));
    d = 1 + aa * d;
    if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c;
    if (Math.abs(c) < floor) c = floor;
    d = 1 / d;
    const delta = d * c;
    result *= delta;
    if (Math.abs(delta - 1) < tolerance) return result;
  }
  throw compensationDomainError("COMPENSATION_REGRESSION_NUMERICAL_FAILURE");
}

function regularizedIncompleteBeta(x: number, a: number, b: number) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const factor = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b)
    + a * Math.log(x) + b * Math.log1p(-x),
  );
  const result = x < (a + 1) / (a + b + 2)
    ? (factor * betaContinuedFraction(a, b, x)) / a
    : 1 - (factor * betaContinuedFraction(b, a, 1 - x)) / b;
  return Math.min(1, Math.max(0, result));
}

function studentTCdf(t: number, degreesOfFreedom: number) {
  if (t === 0) return 0.5;
  const x = degreesOfFreedom / (degreesOfFreedom + t ** 2);
  const tail = 0.5 * regularizedIncompleteBeta(
    x,
    degreesOfFreedom / 2,
    0.5,
  );
  return t > 0 ? 1 - tail : tail;
}

function studentTCritical95(degreesOfFreedom: number) {
  let low = 0;
  let high = 1;
  while (studentTCdf(high, degreesOfFreedom) < 0.975 && high < 1_000_000) high *= 2;
  for (let iteration = 0; iteration < 120; iteration += 1) {
    const midpoint = (low + high) / 2;
    if (studentTCdf(midpoint, degreesOfFreedom) < 0.975) low = midpoint;
    else high = midpoint;
  }
  return (low + high) / 2;
}

function validateInputs(
  y: readonly number[],
  matrix: readonly (readonly number[])[],
  columnNames: readonly string[],
) {
  if (!y.length || matrix.length !== y.length || !matrix.length || !matrix[0].length) {
    throw compensationDomainError("COMPENSATION_REGRESSION_SHAPE_INVALID");
  }
  const p = matrix[0].length;
  if (columnNames.length !== p || new Set(columnNames).size !== p || columnNames.some((name) => !name.trim())) {
    throw compensationDomainError("COMPENSATION_REGRESSION_COLUMNS_INVALID");
  }
  if (matrix.some((row) => row.length !== p)) {
    throw compensationDomainError("COMPENSATION_REGRESSION_SHAPE_INVALID");
  }
  if (y.length <= p) throw compensationDomainError("COMPENSATION_REGRESSION_DOF_INVALID");
  if (!y.every(Number.isFinite) || !matrix.every((row) => row.every(Number.isFinite))) {
    throw compensationDomainError("COMPENSATION_REGRESSION_VALUE_INVALID");
  }
}

export function olsRegression(
  y: readonly number[],
  matrix: readonly (readonly number[])[],
  columnNames: readonly string[],
  options: OlsOptions = {},
): OlsResult {
  validateInputs(y, matrix, columnNames);
  const n = y.length;
  const p = columnNames.length;
  const qr = columnPivotedHouseholderQr(matrix, y);
  if (qr.rank < p) throw compensationDomainError("COMPENSATION_REGRESSION_SINGULAR");

  const pivotedCoefficients = solveUpperTriangular(qr.r, qr.qtY.slice(0, p));
  const estimates = Array.from({ length: p }, () => 0);
  for (let pivot = 0; pivot < p; pivot += 1) {
    estimates[qr.permutation[pivot]] = pivotedCoefficients[pivot];
  }

  const residuals = matrix.map((row, index) => (
    y[index] - row.reduce((total, value, column) => total + value * estimates[column], 0)
  ));
  const yMean = y.reduce((total, value) => total + value, 0) / n;
  const totalSumSquares = y.reduce((total, value) => total + (value - yMean) ** 2, 0);
  const rawResidualSumSquares = residuals.reduce((total, value) => total + value ** 2, 0);
  const yScale = Math.max(1, y.reduce((total, value) => total + value ** 2, 0));
  const residualSumSquares = rawResidualSumSquares <= Number.EPSILON * yScale
    ? 0
    : rawResidualSumSquares;
  const degreesOfFreedom = n - p;
  const variance = residualSumSquares / degreesOfFreedom;
  const rSquared = totalSumSquares === 0
    ? Number(residualSumSquares === 0)
    : 1 - residualSumSquares / totalSumSquares;
  const adjustedRSquared = totalSumSquares === 0
    ? rSquared
    : 1 - (1 - rSquared) * ((n - 1) / degreesOfFreedom);

  const inverseR = inverseUpperTriangular(qr.r, p);
  const pivotedVarianceDiagonal = inverseR.map((row) => (
    variance * row.reduce((total, value) => total + value ** 2, 0)
  ));
  const standardErrors = Array.from({ length: p }, () => 0);
  for (let pivot = 0; pivot < p; pivot += 1) {
    standardErrors[qr.permutation[pivot]] = Math.sqrt(Math.max(0, pivotedVarianceDiagonal[pivot]));
  }
  const critical = studentTCritical95(degreesOfFreedom);
  const coefficients = columnNames.map((name, index): OlsCoefficient => {
    const estimate = estimates[index];
    const standardError = standardErrors[index];
    const t = standardError === 0
      ? estimate === 0 ? 0 : Math.sign(estimate) * Number.MAX_VALUE
      : estimate / standardError;
    const pValue = standardError === 0
      ? estimate === 0 ? 1 : 0
      : Math.min(1, Math.max(0, 2 * (1 - studentTCdf(Math.abs(t), degreesOfFreedom))));
    const margin = critical * standardError;
    return {
      name,
      estimate,
      standardError,
      t,
      pValue,
      confidence95: [estimate - margin, estimate + margin],
    };
  });

  const conditionNumber = matrixConditionNumber(matrix);
  const limitations: string[] = [];
  if (n < 30) limitations.push("样本量少于 30，统计推断稳定性有限。");
  if (Object.values(options.categoryGroupCounts ?? {}).some((count) => count < 10)) {
    limitations.push("类别组样本少于 10，系数稳定性有限。");
  }
  if (conditionNumber > 1e8) limitations.push("设计矩阵条件数过高，系数可能不稳定。");

  const numericResult = [
    rSquared,
    adjustedRSquared,
    conditionNumber,
    ...coefficients.flatMap((coefficient) => [
      coefficient.estimate,
      coefficient.standardError,
      coefficient.t,
      coefficient.pValue,
      ...coefficient.confidence95,
    ]),
  ];
  if (!numericResult.every(Number.isFinite)) {
    throw compensationDomainError("COMPENSATION_REGRESSION_NUMERICAL_FAILURE");
  }

  return {
    coefficients,
    n,
    rank: qr.rank,
    degreesOfFreedom,
    rSquared,
    adjustedRSquared,
    conditionNumber,
    limitations,
  };
}
