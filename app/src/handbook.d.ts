declare module 'virtual:handbook' {
  const sections: import('./core/guide').Section[];
  export default sections;
}
