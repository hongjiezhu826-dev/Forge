"use client";

import { useEffect, useRef, useState } from "react";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { Field } from "../components/ui/Field";

type CatalogFilterProps = { label: string; name: string; initialValue: string; options: ChoiceOption[] };

export function CatalogFilter(props: CatalogFilterProps) {
  return <CatalogFilterField key={props.initialValue} {...props} />;
}

function CatalogFilterField({label, name, initialValue, options}: CatalogFilterProps) {
  const native = useRef<HTMLSelectElement>(null);
  const [value, setValue] = useState(initialValue);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Keep a GET form usable before hydration, including a selection made while the page loads.
    if (native.current) setValue(native.current.value);
    setReady(true);
  }, []);
  return <Field label={label}>{ready
    ? <ChoiceSelect aria-label={label} name={name} value={value} onValueChange={setValue} options={options} placeholder={options[0]?.label} />
    : <select ref={native} name={name} defaultValue={initialValue}>{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>}
  </Field>;
}
