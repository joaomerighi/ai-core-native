interface ProgressMeterProps {
  percent: number;
  approved: number;
  mandatory: number;
}

export function ProgressMeter({
  percent,
  approved,
  mandatory,
}: ProgressMeterProps) {
  return (
    <div className="meter">
      <p className="meter__value" aria-hidden="true">
        {percent}%
      </p>
      <div
        className="meter__track"
        role="progressbar"
        aria-label="Mandatory gates approved"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent} percent, ${approved} of ${mandatory} mandatory gates approved`}
      >
        <div className="meter__fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="meter__detail">
        {approved} of {mandatory} mandatory gates approved
      </p>
    </div>
  );
}
