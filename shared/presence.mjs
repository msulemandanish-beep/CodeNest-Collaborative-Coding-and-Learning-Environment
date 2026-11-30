export const PARTICIPANT_COLORS = [
  "#2F6B4F",
  "#3269B2",
  "#B65F24",
  "#7656A8",
  "#167A78",
  "#A83E62",
  "#8A641C",
  "#4E62B8",
];

export const participantColor = (index) =>
  PARTICIPANT_COLORS[
    ((index % PARTICIPANT_COLORS.length) + PARTICIPANT_COLORS.length) % PARTICIPANT_COLORS.length
  ];
export const validParticipantColor = (value) => PARTICIPANT_COLORS.includes(value);
