'use client';

import { useId } from 'react';
import { Minus,Plus } from 'lucide-react';

export function QuantityStepper({label,value,max,disabled,onChange,description}: {
  label:string;value:number;max:number;disabled?:boolean;onChange:(value:number)=>void;description?:string;
}) {
  const labelId = useId();
  const descriptionId = useId();

  return <div className="quantity-field" role="group" aria-labelledby={labelId} aria-describedby={description ? descriptionId : undefined}>
    <span id={labelId}>{label}</span>
    <div className="quantity-stepper">
      <button type="button" aria-label={'Decrease '+label.toLowerCase()} disabled={disabled || value<=1} onClick={()=>onChange(value-1)}>
        <Minus size={18} aria-hidden="true"/>
      </button>
      <output aria-live="polite" aria-atomic="true">{value}</output>
      <button type="button" aria-label={'Increase '+label.toLowerCase()} disabled={disabled || value>=max} onClick={()=>onChange(value+1)}>
        <Plus size={18} aria-hidden="true"/>
      </button>
    </div>
    {description && <span className="muted quantity-description" id={descriptionId}>{description}</span>}
  </div>;
}
