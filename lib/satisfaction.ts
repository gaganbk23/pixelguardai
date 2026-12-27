export type SatisfactionStatus = 'pending' | 'satisfied' | 'improvement_requested' | 'user_retained' | 'user_approved';
export type Rating = { satisfactionStatus?: SatisfactionStatus; satisfactionPercentage?: number; userFeedback?: string; selectedImprovements?: string[]; userApproved?: boolean; finalAssetId?: string; correctionIteration?: number };
export const THRESHOLD = 80;
export const AREAS = ['Subject or person', 'Face or appearance', 'Background', 'Colours', 'Lighting', 'Object positioning', 'Pose or action', 'Visual details', 'Other'];
export const approve = (p: number, id: string): Rating => ({ satisfactionStatus: 'satisfied', satisfactionPercentage: p, userApproved: true, finalAssetId: id });
export const retain = (p: number | undefined, id: string): Rating => ({ satisfactionStatus: 'user_retained', satisfactionPercentage: p, userApproved: false, finalAssetId: id });
export const improve = (areas: string[], text: string, p?: number): Rating => ({ satisfactionStatus: 'improvement_requested', satisfactionPercentage: p, selectedImprovements: areas, userFeedback: text.trim(), userApproved: false });
