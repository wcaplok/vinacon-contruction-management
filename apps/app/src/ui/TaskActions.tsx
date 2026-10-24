import { View } from 'react-native';
import type { AllowedAction } from '@vinacon/shared';
import { Button } from './Button';

export function TaskActions({ actions, onAction }: { actions: AllowedAction[]; onAction(action: AllowedAction): void }) {
  return <View style={{ gap: 8 }}>{actions.map((action) => <Button key={action.action} label={action.enabled ? action.label : `${action.label} · ${action.disabledReason ?? ''}`} kind={action.primary ? 'primary' : 'secondary'} disabled={!action.enabled} onPress={() => onAction(action)} />)}</View>;
}
