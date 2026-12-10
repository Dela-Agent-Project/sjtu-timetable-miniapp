import { useQuery } from '@tanstack/react-query';
export { timetableClient } from '../api';
import { timetableClient } from '../api';

export function useTimetableState(semester?: string) {
  return useQuery({
    queryKey: ['timetable', 'state', semester ?? 'current'],
    queryFn: () => timetableClient.state(semester),
    refetchInterval: (query) => (query.state.data?.sync.phase !== 'idle' ? 1000 : false),
  });
}
