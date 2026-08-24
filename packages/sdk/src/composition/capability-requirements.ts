import type { HostCapabilityRequest } from "../host/contract.js";

type HostRequirementSource = Readonly<{
  requiredHostCapabilities: readonly HostCapabilityRequest[];
  optionalHostCapabilities: readonly HostCapabilityRequest[];
}>;

export function mergeHostRequirements(
  descriptors: readonly HostRequirementSource[],
): Readonly<{
  required: readonly HostCapabilityRequest[];
  optional: readonly HostCapabilityRequest[];
}> {
  const merged = new Map<string, HostCapabilityRequest>();
  for (const descriptor of descriptors) {
    for (const request of [
      ...descriptor.requiredHostCapabilities,
      ...descriptor.optionalHostCapabilities,
    ]) {
      const previous = merged.get(request.id);
      const stronger = !previous ||
        request.minMajor > previous.minMajor ||
        (request.minMajor === previous.minMajor && request.minMinor > previous.minMinor);
      merged.set(request.id, Object.freeze({
        id: request.id,
        minMajor: stronger || !previous ? request.minMajor : previous.minMajor,
        minMinor: stronger || !previous ? request.minMinor : previous.minMinor,
        required: request.required || previous?.required === true,
      }));
    }
  }
  const canonical = [...merged.values()].sort((left, right) => (
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  ));
  return Object.freeze({
    required: Object.freeze(canonical.filter(({ required }) => required)),
    optional: Object.freeze(canonical.filter(({ required }) => !required)),
  });
}
