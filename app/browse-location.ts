'use client';

import { useEffect,useMemo,useState } from 'react';
import { distanceKm,nearbyCity,type CityLocation,type Coordinates } from '@/lib/nearby-city';

export const automaticCityOption = '@current';
const locationKey = 'outsyd:browse-city';
let cityDirectory:Promise<CityLocation[]>|undefined;

function loadCities() {
  cityDirectory ??= fetch('/geography/cities.json').then(response=>{
    if (!response.ok) throw new Error('The city directory is unavailable.');
    return response.json() as Promise<CityLocation[]>;
  }).catch(error=>{
    cityDirectory = undefined;
    throw error;
  });
  return cityDirectory;
}

export function useBrowseLocation(eventCities:readonly string[]) {
  const [manualCity,setManualCity] = useState<string|null|undefined>(undefined);
  const [position,setPosition] = useState<Coordinates|null>(null);
  const [locations,setLocations] = useState<CityLocation[]>();
  const [retry,setRetry] = useState(0);

  useEffect(()=>{
    function restore() {
      try { setManualCity(localStorage.getItem(locationKey) || null); }
      catch { setManualCity(null); }
    }
    function changed(event:StorageEvent) {
      if (event.key===locationKey || event.key===null) restore();
    }
    restore();
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);

  useEffect(()=>{
    if (manualCity!==null || !window.isSecureContext || !navigator.geolocation) return;
    let watch:number|undefined;
    let loaded = false;
    let active = true;
    const geolocation = navigator.geolocation;

    function refreshWatch() {
      if (watch!==undefined) { geolocation.clearWatch(watch); watch=undefined; }
      if (document.visibilityState==='hidden') return;
      watch = geolocation.watchPosition(({coords})=>{
        if (!active || coords.accuracy>50000) return;
        const point = {latitude:coords.latitude,longitude:coords.longitude};
        setPosition(previous=>previous && distanceKm(previous,point)<1 ? previous : point);
        if (loaded) return;
        loaded = true;
        void loadCities().then(data=>{ if (active) setLocations(data); },()=>{ loaded=false; });
      },()=>{}, {maximumAge:60000,timeout:12000});
    }

    refreshWatch();
    document.addEventListener('visibilitychange',refreshWatch);
    return ()=>{
      active = false;
      if (watch!==undefined) geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange',refreshWatch);
    };
  },[manualCity,retry]);

  const detectedCity = useMemo(()=>position && locations ? nearbyCity(position,locations,eventCities) : '',[position,locations,eventCities]);

  function chooseCity(value:string) {
    const city = value===automaticCityOption ? null : value;
    setManualCity(city);
    if (city===null) {
      setPosition(null);
      setRetry(attempt=>attempt+1);
    }
    try {
      if (city===null) localStorage.removeItem(locationKey);
      else localStorage.setItem(locationKey,city);
    } catch { /* Keep the choice in memory when storage is unavailable. */ }
  }

  return {manualCity,detectedCity,chooseCity};
}
