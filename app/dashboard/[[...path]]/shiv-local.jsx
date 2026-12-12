'use client';
import {useEffect,useState} from 'react';

export function usePersonalRecords(user,scope){
  const key='shiv-os:'+scope+':'+user.email.toLowerCase();
  const [state,setState]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    try{
      const decoded=JSON.parse(localStorage.getItem(key)??'[]');
      if(!Array.isArray(decoded))throw Error();
      setState({key,rows:decoded});
    }catch{setError('Saved data could not be read in this browser.');}
  },[key]);
  const records=state?.key===key?state.rows:null;
  function save(rows){
    try{
      localStorage.setItem(key,JSON.stringify(rows));
      setState({key,rows});setError('');
      return true;
    }catch{setError('Changes could not be saved in this browser.');return false;}
  }
  return {records,save,error};
}
