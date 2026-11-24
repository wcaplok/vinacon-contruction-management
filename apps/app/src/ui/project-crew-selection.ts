export interface ProjectCrewCandidate {
  id: number;
  code: string;
  name: string;
  tradeId: number;
  tradeName: string;
  status: string;
}

export function getEligibleProjectCrews<T extends ProjectCrewCandidate>(
  crews: T[],
  activeCrewIds: ReadonlySet<number>,
): T[] {
  return crews.filter((crew) => crew.status === 'ACTIVE' && !activeCrewIds.has(crew.id));
}

export function filterProjectCrewCandidates<T extends ProjectCrewCandidate>(
  crews: T[],
  searchText: string,
  tradeId: string,
): T[] {
  const normalizedSearch = searchText.trim().toLocaleLowerCase('vi');
  return crews.filter((crew) => {
    const matchesSearch = !normalizedSearch
      || crew.code.toLocaleLowerCase('vi').includes(normalizedSearch)
      || crew.name.toLocaleLowerCase('vi').includes(normalizedSearch);
    const matchesTrade = !tradeId || String(crew.tradeId) === tradeId;
    return matchesSearch && matchesTrade;
  });
}
